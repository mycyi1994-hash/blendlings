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
kitchen, the bedrooms, the basement, the garden. I can climb any wall; furniture is just scenery." Walk in through the front door (you play
over the shoulder; V looks through your own eyes).

Stop in the middle of the living room floor. "No hiding spots to find: I hide wherever I stand. The gold ring says
this floor counts." Press E (or tap *Hide on the floorboards*): the paint dock opens.

"Each part has to match what's around me: my legs the floor, the rest what's behind me." Click your torso, mix its
colour and light by eye, pick *Stripes*, then *All* copies it to every part. Watch the red square on the floor shrink
as the paint gets better: "This square is my catch box. A ball landing inside it finds me. Sloppy paint, 3.5 metres.
Perfect paint, 1.5." Orbit around yourself to check. Then show the shortcut: press *Pick* and click the floor
under you. "The eyedropper takes the colour as I see it, light and shade included."

Open the pose button: six cards at once. Pick *Crouch*. "Poses are just for show." Click *Hide here*. "Where I stand,
my four paints and my pose are encrypted in the browser. The contract works out how big my catch box is without ever
seeing any of it."

Back on the title screen, show your hiding card, then open the room panel (bottom right) and switch on *Show what
the chain sees*: "This is all anyone else gets."

> 거실 한가운데 마룻바닥(floorboards)이 시연하기 좋아(줄무늬라 Stripes로 맞추기 쉬움). E를 누르면 바로 칠하기 창이
> 떠. 색을 맞출수록 바닥의 빨간 네모가 작아지는 걸 꼭 보여주기. 숨은 뒤 오른쪽 아래 버튼 → "Show what the chain sees"를
> 켜면 빈 집만 보여. 이게 체인이 보는 전부라고 말하기.

**1:10 – 2:10 · Seek (wallet B)**

"Now I'm a seeker, with five paint balls." Open the map (M), tap two areas, Scan. "The contract counts who is hiding
there without seeing anyone, and only I can read the answer: one in the living room, none in the kitchen." (Both
empty? Press **Scan two more areas**, 10 more seeds.) Walk over,
climb a wall for a better angle, and aim at the floor. "The white square is what a ball covers: anyone in it is
found, however well they painted. The red one is how far a sloppy painter is found." Spread five balls so the squares
cover the room. "My throws are encrypted too. Nobody learns where I aimed." Fire.

While it settles (the clock on the pill keeps running): "The contract tests every ball against every hider's
encrypted catch box, then decrypts exactly one thing, which hiders got hit, with a proof it checks onchain."

Result: the Blendling pops out crouching on the floor, painted exactly as it hid. "Caught. Now, and only now, where it
stood, its paint and its pose are public." Point out a rustle if there is one: "This ball landed in the same 8-metre
square as someone hiding. Only I know that."

> 스캔은 거실(Living room)과 다른 한 곳을 고르면 결과가 깔끔하게 나와. 공을 던질 땐 흰 네모끼리 겹치지 않게 펼쳐
> 던지면 잡힐 확률이 커져. 기다리는 동안은 위 문장을 말하면 시간이 맞아.

**2:10 – 2:40 · Why FHE**

"A game server would know where everyone is. Commit-reveal needs the hider to come back and reveal. Here the chain
computes on encrypted state, so the house plays asynchronously, and a hider who slips away after two minutes keeps
their secret forever. The paint score, the catch box, the scan counts: all computed on ciphertext."

**2:40 – 3:00 · Close**

"Blendlings. Walk in, paint yourself, vanish. Practice with bots and no wallet on a map four times bigger, or play
live on Sepolia. Links below."

> 마지막에 연습 모드의 큰 맵(이웃집, 수영장, 길, 지하도, 공원)을 몇 초 보여주면 좋아.
