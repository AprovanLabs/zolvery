# Voice control keeps the microphone open

- **Status**: accepted. Amends [Voice control](2027-01-01-voice-control.md).
- **Date**: 2027-01-01

## Context

Voice control plays no sounds of its own. Some devices do whenever the microphone opens or closes: Android beeps at each start of speech recognition before Chrome 160, and an iPhone used as a Mac's microphone chimes. Opening the microphone again also leaves a gap in which words are lost.

## Decision

- One recognition session lasts as long as the device allows. On Android that means continuous sessions from Chrome 157, which fixed them. If such a session fails or keeps leaving phrases open, the page goes back to one phrase a session.
- Restarting a match hands the open session to the next match. It closes at once when the player pauses, turns voice off, hides the page, or leaves, and after five seconds if no match takes it.
- Changing whether replies are spoken leaves the session alone.

## Alternatives

- Adding quieter cues of our own: they would come on top of the device's, which a page can't silence.
- Keeping the microphone open during spoken replies: the recognizer would hear the reply, and its words could arrive after the reply ended.
- Ending a phrase the engine holds open without a new session: the engine may revise or restart that text, and guessing which words are new can drop a "cancel".

## Consequences

- Older versions of Chrome on Android still beep for each phrase.
