# 3-minute demo script

A real person on camera or voice (AI video or voice is not accepted). Screen-record the live Sepolia app (`?live`)
with two wallets in two browser windows. For B-roll, practice mode with `?seed=11` is reproducible and `?xray` shows
where the bots hide.

> 녹화 전 준비: 지갑 A(숨는 사람)와 지갑 B(찾는 사람)를 각각 다른 브라우저 창에 연결해 두기. 둘 다 Sepolia ETH와
> 씨앗(Join)이 있어야 해. 찾기는 결과까지 30~60초 걸리니, 그 부분은 편집으로 줄여도 돼.

**0:00 – 0:20 · Hook**

"Hide-and-seek can't exist on a blockchain: the moment you hide, anyone with a block explorer knows where you are.
This is Blendlings. You paint yourself to vanish, and even the contract can't see you."

> 타이틀 화면(집 전경이 천천히 도는 화면)을 보여주면서 말하기.

**0:20 – 1:10 · Hide (wallet A)**

Click Hide. "Two minutes to hide. I'm a little mannequin, and the whole house is the board: the living room, the
kitchen, the bedrooms, the basement, the garden. I can climb anything." Walk in through the front door (you play
over the shoulder; V looks through your own eyes). Walk to the sofa and click the seat: the Blendling hops on.

"My legs have to match what I sit on, the seat. My head, torso and arms have to match what's behind me, the back
rest." Click your own torso and mix its colour and light by eye; *All* copies it to every part, then fix the legs.
Orbit around yourself to check. "There's no swatch that equals the sofa. You match it by eye, part by part."

Tap *Pose* until it sits: "Poses are just for show." Click *Hide here*. "My spot, four paints and my pose are
encrypted in the browser. The contract works out how well I'm hidden without ever seeing any of it."

Back on the title screen, show your hiding card, then open the room panel (bottom right) and switch on *Show what
the chain sees*: "This is all anyone else gets."

> 거실 소파 앉는 면(Sofa seat)이 시연하기 좋아. 다리는 소파 색, 나머지는 등받이 색. 숨은 뒤 오른쪽 아래 버튼 →
> "Show what the chain sees"를 켜면 빈 집만 보여. 이게 체인이 보는 전부라고 말하기.

**1:10 – 2:10 · Seek (wallet B)**

"Now I'm a seeker, with five paint balls." Open the map (M), tap two areas, Scan. "The contract counts who is hiding
there without seeing anyone, and only I can read the answer: one in the living room, none in the kitchen." Walk over,
climb something for a better angle, throw paint balls at the sofa. "My throws are encrypted too. Nobody learns where
I aimed." Fire.

While it settles (the clock on the pill keeps running): "The contract tests every shot against every hider's
encrypted catch region, then decrypts exactly one thing, which hiders got hit, with a proof it checks onchain."

Result: the Blendling pops out sitting on the sofa, painted exactly as it hid. "Caught. Now, and only now, its spot,
paint and pose are public." Point out a rustle if there is one: "This ball landed on a surface where someone is
hiding. Only I know that."

> 스캔은 거실(Living room)과 다른 한 곳을 고르면 결과가 깔끔하게 나와. 기다리는 동안은 위 문장을 말하면 시간이 맞아.

**2:10 – 2:40 · Why FHE**

"A game server would know where everyone is. Commit-reveal needs the hider to come back and reveal. Here the chain
computes on encrypted state, so the house plays asynchronously, and a hider who slips away after two minutes keeps
their secret forever. Paint quality, the catch region, the scan counts: all computed on ciphertext."

**2:40 – 3:00 · Close**

"Blendlings. Walk in, paint yourself, vanish. Practice with bots and no wallet on a map four times bigger, or play
live on Sepolia. Links below."

> 마지막에 연습 모드의 큰 맵(이웃집, 수영장, 길, 지하도, 공원)을 몇 초 보여주면 좋아.
