# 3-minute demo script

A real person on camera or voice (AI video or voice is not accepted). Screen-record the live Sepolia app (`?live`)
with two wallets in two browser windows. For B-roll, practice mode with `?seed=11` is reproducible, and seeking there
shows the bots standing in their paint.

About 340 spoken words: that is three minutes at an easy pace, with room for the cuts below. Waiting for blocks and
decryption is cut in the edit.

> 녹화 전 준비: 지갑 A(숨는 사람)와 지갑 B(찾는 사람)를 각각 다른 브라우저 창에 연결해 두기. 둘 다 Sepolia ETH와
> 씨앗(Join)이 있어야 해. 지갑 A가 어느 구역에 숨는지 미리 정해 두면 촬영이 쉬워. 블록과 복호화를 기다리는 부분은
> 편집으로 잘라. 말할 분량은 약 340단어라서 천천히 말해도 3분 안에 들어가.

**0:00 – 0:20 · Hook**

"On a blockchain, hide-and-seek is over the moment you hide: anyone with a block explorer knows where you are. This is
Blendlings. You paint yourself to vanish. The chain can't see you. A seeker can, but only if they pay you to look."

> 타이틀 화면(집 전경이 천천히 도는 화면)을 보여주면서 말하기.

**0:20 – 1:05 · Hide (wallet A)**

Click Hide and walk in. Stop on the living room floorboards and press E. "I hide wherever I stand. No hiding spots,
and the furniture is just scenery."

Press *Pick*, click the floor, pick *Stripes*, then *All parts*. "My legs match the floor, the rest matches what's
behind me. The contract scores this paint job under encryption: the better it is, the closer a ball has to land."

Switch to the *Line* tool and draw two dark seams down the body. "The brush is for the seeker's eyes." Pick *Crouch*,
press *Hide here*. "My spot, my paint and my pose go onchain as ciphertext."

Open the room panel (bottom right) and switch on *Show what the chain sees*. "And this is all anyone else gets: an empty
house."

> 거실 마룻바닥이 시연하기 좋아(줄무늬라 Stripes로 맞추기 쉬움). Pick으로 바닥을 찍고 All parts, 그다음 Line으로
> 마루 틈 같은 어두운 줄 두 개. 숨은 뒤 오른쪽 아래 버튼 → "Show what the chain sees".

**1:05 – 2:05 · Seek (wallet B)**

Press Seek and walk in. "Now I'm the seeker. The house looks empty, and for me it is."

Point into the hallway, press E, confirm. "Fifteen seeds, paid to everyone hiding. Nobody here. The contract compared,
on ciphertext, the room I asked for with the room each hider is in, and it doesn't learn which room I asked for."

Point into the living room, press E, confirm. The Blendling appears. "Same fee. This time somebody's here, painted
like the floor. Only I can decrypt them." Look around slowly, then find it. "There." Crosshair on it, click: the ball
splats and the name lights up.

Press Done. "My shots go to the contract encrypted. It tests every ball against every hider, then decrypts one thing,
who got caught, with a proof it checks onchain. My screen was a preview; the contract is the referee."

Result card: "Caught. Now, and only now, its spot, its paint and its pose are public."

> E를 누를 때마다 지갑 확인 1번, 처음 한 번은 서명도 떠. Done 뒤에 지갑 확인 2번(쏘기, 정산)과 30~60초 대기가 있어.
> 대기는 잘라내고 결과 카드로 바로 넘어가.

**2:05 – 2:40 · Why FHE**

"A game server would know where everyone is, and decide who else gets to know. Here the contract decides. It sells
sight one room at a time, pays the hiders for every look, and computes the camouflage and every hit without ever seeing
a position. There are no dice in this game, so there is no randomness to trust: every catch settles with a decryption
proof that anyone can check. Hiders who slip away were only ever seen by seekers who paid them."

**2:40 – 3:00 · Close**

"Blendlings. Paint yourself, vanish, or go find the ones who did. Play live on Sepolia, or with bots and no wallet.
Links below."

> 마지막 몇 초는 연습 모드의 큰 맵(이웃집, 수영장, 길, 공원)을 보여주면 좋아.
