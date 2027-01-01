# Small proof that a tiny on-device ranker can learn to match commands to moves.
# python finetune.py train-turns.json train-cases.json test-turns.json test-cases.json
import json, random, sys, time, re
import torch
from transformers import AutoTokenizer, AutoModelForSequenceClassification

torch.manual_seed(0); random.seed(0); torch.set_num_threads(4)
NAME = 'cross-encoder/ms-marco-MiniLM-L-6-v2'
tok = AutoTokenizer.from_pretrained(NAME)
model = AutoModelForSequenceClassification.from_pretrained(NAME)

def load(t, c):
    T = {x['id']: x for x in json.load(open(t))}
    return [(T[x['turn']], x) for x in json.load(open(c)) if x['kind'] == 'clear' and x['turn'] in T]

train, test = load(sys.argv[1], sys.argv[2]), load(sys.argv[3], sys.argv[4])
seen = {t['slug'] for t, _ in train}
test = [(t, c) for t, c in test if t['slug'] not in seen]

def scores(q, opts):
    b = tok([q] * len(opts), opts, padding=True, truncation=True, max_length=80, return_tensors='pt')
    return model(**b).logits[:, 0]

def words(s): return set(re.findall(r'[a-z0-9]+', s.lower()))
def overlap():
    ok = 0
    for t, c in test:
        w = words(c['say']); s = [len(w & words(m['text'])) for m in t['moves']]
        ok += s.index(max(s)) in c['want']
    return ok / len(test)

@torch.no_grad()
def evaluate(tag):
    model.eval(); res = {}; ms = []
    for t, c in test:
        a = time.time(); s = scores(c['say'], [m['text'] for m in t['moves']]); ms.append(time.time() - a)
        r = res.setdefault(t['source'], [0, 0]); r[0] += int(s.argmax()) in c['want']; r[1] += 1
    tot = sum(v[0] for v in res.values()) / len(test)
    ms.sort()
    print(tag, f'{tot:.3f}', {k: round(a / b, 3) for k, (a, b) in res.items()}, f'p50 {ms[len(ms)//2]*1000:.0f}ms p95 {ms[int(len(ms)*.95)]*1000:.0f}ms', flush=True)

print('train', len(train), 'games', len(seen), 'test', len(test), 'params', sum(p.numel() for p in model.parameters()))
print('word overlap', f'{overlap():.3f}')
evaluate('before')
opt = torch.optim.AdamW(model.parameters(), lr=4e-5)
epochs = 3
steps = epochs * len(train) // 8
sched = torch.optim.lr_scheduler.OneCycleLR(opt, 5e-5, total_steps=steps + 10, pct_start=0.1)
for e in range(epochs):
    model.train(); random.shuffle(train)
    for i, (t, c) in enumerate(train):
        pos = random.choice(c['want'])
        neg = [j for j in range(len(t['moves'])) if j not in c['want']]
        random.shuffle(neg)
        idx = [pos] + neg[:7]
        if len(idx) < 2: continue
        loss = torch.nn.functional.cross_entropy(scores(c['say'], [t['moves'][j]['text'] for j in idx])[None], torch.tensor([0])) / 8
        loss.backward()
        if i % 8 == 7:
            opt.step(); sched.step(); opt.zero_grad()
    evaluate(f'epoch {e+1}')
