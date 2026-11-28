/**
 * Interactive 15-Second Tutorial Micro-Boards (3 Guided Stages, 1 Click Each).
 */

import { TILE_TYPES } from './circuit.mjs';

function blankCells(size) {
  const out = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      out.push({
        r,
        c,
        type: TILE_TYPES.EMPTY,
        rot: 0,
        rotatable: false,
        polarity: 1,
        requiredPolarity: 1,
      });
    }
  }
  return out;
}

function put(cells, size, r, c, spec) {
  cells[r * size + c] = {
    r,
    c,
    type: spec.type,
    rot: spec.rot & 3,
    rotatable: Boolean(spec.rotatable),
    polarity: spec.polarity ?? 1,
    requiredPolarity: spec.requiredPolarity ?? 1,
  };
}

export function getTutorialStages() {
  // Stage 1: 90° Corner Relay (1 click at (2, 2))
  const s1 = blankCells(5);
  put(s1, 5, 2, 0, { type: TILE_TYPES.SOURCE, rot: 1, polarity: 1 });
  // Beam travels East into West face (3) of (2,2). Solved to exit North (0) needs rot=3.
  // Start at rot=2 so 1 clockwise click snaps to rot=3!
  put(s1, 5, 2, 2, { type: TILE_TYPES.RELAY, rot: 2, rotatable: true });
  put(s1, 5, 0, 2, { type: TILE_TYPES.RECEIVER, rot: 2, requiredPolarity: 1 });

  // Stage 2: T-Splitter & Phase Inverter (+/-) (2 clicks total: Splitter at (2,2) + Inverter at (1,2))
  const s2 = blankCells(5);
  put(s2, 5, 2, 0, { type: TILE_TYPES.SOURCE, rot: 1, polarity: 1 });
  // Splitter solved rot=1 (in West=3, out North=0 & South=2). Start at rot=0 -> 1 click!
  put(s2, 5, 2, 2, { type: TILE_TYPES.SPLITTER, rot: 0, rotatable: true });
  // North branch passes through Inverter solved rot=0 (in South=2 -> out North=0, flips + to -). Start at rot=3 -> 1 click!
  put(s2, 5, 1, 2, { type: TILE_TYPES.INVERTER, rot: 3, rotatable: true });
  put(s2, 5, 0, 2, { type: TILE_TYPES.RECEIVER, rot: 2, requiredPolarity: -1 });
  put(s2, 5, 4, 2, { type: TILE_TYPES.RECEIVER, rot: 0, requiredPolarity: 1 });

  // Stage 3: Coincidence AND Gate (1 click on AND Gate at (2, 3))
  const s3 = blankCells(5);
  put(s3, 5, 2, 0, { type: TILE_TYPES.SOURCE, rot: 1, polarity: 1 });
  put(s3, 5, 4, 3, { type: TILE_TYPES.SOURCE, rot: 0, polarity: 1 });
  // Beams arrive at (2,3) from West (face 3) and South (face 2).
  // AND gate with rot=0 reads face 2 (South) & face 3 (West) and fires North (0)!
  // Start at rot=3 -> 1 click!
  put(s3, 5, 2, 3, { type: TILE_TYPES.AND, rot: 3, rotatable: true });
  put(s3, 5, 0, 3, { type: TILE_TYPES.RECEIVER, rot: 2, requiredPolarity: 1 });

  return [
    {
      id: 'tut-1',
      step: 1,
      totalSteps: 3,
      size: 5,
      par: 1,
      highlightCells: [{ r: 2, c: 2 }],
      titleEn: '1/3 · Corner Waveguide Relay',
      titleZh: '1/3 · 直角波导中继',
      promptEn: 'Tap the highlighted 90° Relay once (+90° CW) to bend the amber beam north into Receiver RX.',
      promptZh: '点击高亮的直角中继 1 次（顺时针转 90°），将琥珀色光束向上折射进 RX 接收端。',
      cells: s1,
    },
    {
      id: 'tut-2',
      step: 2,
      totalSteps: 3,
      size: 5,
      par: 2,
      highlightCells: [{ r: 2, c: 2 }, { r: 1, c: 2 }],
      titleEn: '2/3 · T-Splitter & Phase Inverter (−)',
      titleZh: '2/3 · T 型分束与相位反相 (−)',
      promptEn: 'Align the T-Splitter to branch North & South, then align the Inverter (¬) so the top Receiver gets Cyan (−) polarity.',
      promptZh: '旋转中心 T 型分束器向南北分流，再对准上方反相器 (¬)，把琥珀正相 (+) 翻转为青色反相 (−) 解锁终端。',
      cells: s2,
    },
    {
      id: 'tut-3',
      step: 3,
      totalSteps: 3,
      size: 5,
      par: 1,
      highlightCells: [{ r: 2, c: 3 }],
      titleEn: '3/3 · Coincidence AND Gate (&)',
      titleZh: '3/3 · 双路同相与门 (&)',
      promptEn: 'An AND gate fires only when BOTH perpendicular input pins receive matching polarity. Tap the AND gate once to lock!',
      promptZh: '与门 (&) 需要相邻两个输入端同时接入同相光束才会激发。点击与门 1 次完成合流破译！',
      cells: s3,
    },
  ];
}
