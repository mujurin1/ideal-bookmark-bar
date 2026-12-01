// 元に戻す / やり直すときの、ブックマーク操作の確認と逆操作の計画（純粋関数）

/** 記録するブックマークの操作。index は Chrome で確定した位置（その操作の直前 / 直後） */
export type BmOp =
  | { kind: 'move'; id: string; from: { parentId: string; index: number }; to: { parentId: string; index: number } }
  | { kind: 'rename'; id: string; from: string; to: string };

/** 実行する手順（move の index は chrome.bookmarks.move にそのまま渡す値） */
export type ReplayStep =
  | { kind: 'move'; id: string; parentId: string; index: number }
  | { kind: 'rename'; id: string; title: string };

export type ReplayPlan =
  | {
      ok: true;
      steps: ReplayStep[];
      /** 実行後の各フォルダの並び（楽観的更新用） */
      children: Record<string, string[]>;
    }
  | { ok: false; reason: string };

/** ops に関わるフォルダ */
export function involvedParents(ops: readonly BmOp[]): string[] {
  const s = new Set<string>();
  for (const op of ops) {
    if (op.kind === 'move') {
      s.add(op.from.parentId);
      s.add(op.to.parentId);
    }
  }
  return [...s];
}

/** 名前の変更に関わる ID */
export const renamedIds = (ops: readonly BmOp[]) => ops.filter((o) => o.kind === 'rename').map((o) => o.id);

/**
 * 元に戻す（undo：新しい順に to → from）/ やり直す（redo：古い順に from → to）の計画。
 * 各操作の前に、今の状態（シミュレーション上）が期待どおり（undo は to、redo は from）かを確かめ、
 * 1 つでも違えば ok: false。
 * move の index は Chrome の数え方（同じ親の中では取り除く前の位置で数える）に換算する。
 */
export function planReplay(
  ops: readonly BmOp[],
  dir: 'undo' | 'redo',
  children: Record<string, readonly string[]>,
  titles: Record<string, string>,
): ReplayPlan {
  const state: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(children)) state[k] = [...v];
  const t = { ...titles };
  const steps: ReplayStep[] = [];
  const seq = dir === 'undo' ? [...ops].reverse() : [...ops];

  for (const op of seq) {
    if (op.kind === 'rename') {
      const expect = dir === 'undo' ? op.to : op.from;
      const next = dir === 'undo' ? op.from : op.to;
      if (t[op.id] !== expect) return { ok: false, reason: `title changed: ${op.id}` };
      t[op.id] = next;
      steps.push({ kind: 'rename', id: op.id, title: next });
      continue;
    }
    const cur = dir === 'undo' ? op.to : op.from;
    const target = dir === 'undo' ? op.from : op.to;
    const arr = state[cur.parentId];
    if (!arr || arr[cur.index] !== op.id) return { ok: false, reason: `position changed: ${op.id}` };
    const dst = state[target.parentId];
    if (!dst) return { ok: false, reason: `folder not found: ${target.parentId}` };
    arr.splice(cur.index, 1);
    if (target.index > dst.length) return { ok: false, reason: `index out of range: ${op.id}` };
    dst.splice(target.index, 0, op.id);
    // 同じ親で後ろへ動かすときは、取り除く前の位置で数えるので +1
    const index = cur.parentId === target.parentId && target.index > cur.index ? target.index + 1 : target.index;
    steps.push({ kind: 'move', id: op.id, parentId: target.parentId, index });
  }
  return { ok: true, steps, children: state };
}
