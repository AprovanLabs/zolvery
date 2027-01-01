import AVFoundation
import Speech

/// Apple's speech recognition over the microphone. Audio stays in memory.
@MainActor
final class SpeechEars: Ears {
  /// Made on first use, so launching the app touches nothing.
  private lazy var recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
  private var engine: AVAudioEngine?
  private let feed = Feed()
  private var task: SFSpeechRecognitionTask?
  private var tell: ((Speech) -> Void)?
  /// Counts requests, so a replaced one is ignored.
  private var turn = 0
  private var watching: [NSObjectProtocol] = []
  private var before: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
  /// Set when recognition on the device keeps failing, to use Apple's service.
  private var remote = false
  private var misses = 0
  private var rerouted = Date.distantPast

  private var denied: Bool {
    let speech = SFSpeechRecognizer.authorizationStatus()
    return speech == .denied || speech == .restricted
      || AVAudioApplication.shared.recordPermission == .denied
  }

  func allow() async -> ListenState {
    if denied { return .blocked }
    guard let recognizer else { return .none }
    guard await AVAudioApplication.requestRecordPermission() else { return .blocked }
    let speech = await withCheckedContinuation { c in
      SFSpeechRecognizer.requestAuthorization { @Sendable in c.resume(returning: $0) }
    }
    guard speech == .authorized else { return .blocked }
    return recognizer.isAvailable ? .on : .none
  }

  func start(_ hints: [String], _ tell: @escaping (Speech) -> Void) -> ListenState {
    let audio = AVAudioSession.sharedInstance()
    before = (audio.category, audio.mode, audio.categoryOptions)
    do {
      // Game sounds carry on through the speaker.
      try audio.setCategory(
        .playAndRecord, mode: .default,
        options: [.defaultToSpeaker, .mixWithOthers, .allowBluetoothA2DP])
      try audio.setActive(true)
      try? audio.setAllowHapticsAndSystemSoundsDuringRecording(true)
      guard audio.isInputAvailable else {
        release()
        return .none
      }
      try capture()
    } catch {
      Journal.note("listen: no capture \((error as NSError).code)")
      release()
      return .off
    }
    self.tell = tell
    watch(AVAudioSession.interruptionNotification) { [weak self] n in
      let type = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
      if type == AVAudioSession.InterruptionType.began.rawValue {
        Task { @MainActor in self?.tell?(.lost(.off)) }
      }
    }
    watch(AVAudioSession.mediaServicesWereResetNotification) { [weak self] _ in
      Task { @MainActor in self?.tell?(.lost(.off)) }
    }
    next(hints)
    return .on
  }

  private func capture() throws {
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw NSError(domain: "listen", code: 1)
    }
    let feed = feed
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
      feed.append(buffer)
    }
    self.engine = engine
    engine.prepare()
    try engine.start()
    // A new route, such as headphones, stops the engine.
    watch(.AVAudioEngineConfigurationChange, engine) { [weak self, weak engine] _ in
      Task { @MainActor in
        guard let self, let engine, self.engine === engine, !engine.isRunning else { return }
        self.drop()
        guard Date().timeIntervalSince(self.rerouted) > 2 else {
          self.tell?(.lost(.off))
          return
        }
        self.rerouted = Date()
        do {
          try self.capture()
          // The new input may have another format, so the request starts over.
          self.forget()
          self.tell?(.ended(nil))
        } catch {
          self.tell?(.lost(.off))
        }
      }
    }
  }

  private func watch(
    _ name: Notification.Name, _ object: AnyObject? = nil,
    _ run: @escaping @Sendable (Notification) -> Void
  ) {
    watching.append(
      NotificationCenter.default.addObserver(forName: name, object: object, queue: .main, using: run))
  }

  func next(_ hints: [String]) {
    forget()
    guard let recognizer else { return }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.addsPunctuation = false
    request.contextualStrings = hints
    let local = !remote && recognizer.supportsOnDeviceRecognition
    request.requiresOnDeviceRecognition = local
    let mine = turn
    let began = Date()
    feed.use(request)
    task = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
      let text = result?.bestTranscription.formattedString
      let done = result?.isFinal == true || error != nil
      let code = (error as NSError?).map { ($0.domain, $0.code) }
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          guard let self, self.turn == mine, let tell = self.tell else { return }
          guard done else {
            if let text { tell(.words(text)) }
            return
          }
          self.forget()
          if let (domain, code) = code {
            // 1110 is silence and 203 is an ordinary retry.
            if code != 1110 { Journal.note("listen: \(domain) \(code)") }
            if self.denied { return tell(.lost(.blocked)) }
            // 201 means dictation is turned off.
            if domain == "kLSRErrorDomain" && code == 201 { return tell(.lost(.none)) }
            if local, code != 1110, Date().timeIntervalSince(began) < 1 {
              self.misses += 1
              if self.misses >= 2 { self.remote = true }
            }
          } else {
            self.misses = 0
          }
          tell(.ended(text))
        }
      }
    }
  }

  func stop() {
    tell = nil
    forget()
    release()
  }

  private func forget() {
    turn += 1
    feed.use(nil)
    task?.cancel()
    task = nil
  }

  private func drop() {
    engine?.stop()
    engine?.inputNode.removeTap(onBus: 0)
    engine = nil
  }

  private func release() {
    for w in watching { NotificationCenter.default.removeObserver(w) }
    watching = []
    drop()
    let audio = AVAudioSession.sharedInstance()
    try? audio.setActive(false, options: .notifyOthersOnDeactivation)
    if let (category, mode, options) = before {
      try? audio.setCategory(category, mode: mode, options: options)
    }
    before = nil
  }
}

/// Passes audio from the engine's thread to the current request.
private final class Feed: @unchecked Sendable {
  private let lock = NSLock()
  private var request: SFSpeechAudioBufferRecognitionRequest?

  func use(_ r: SFSpeechAudioBufferRecognitionRequest?) {
    lock.withLock {
      request?.endAudio()
      request = r
    }
  }

  func append(_ buffer: AVAudioPCMBuffer) {
    lock.withLock { request?.append(buffer) }
  }
}
