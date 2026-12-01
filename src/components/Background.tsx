import { Show } from 'solid-js';
import { bgState } from '../lib/background';

/** 背景画像レイヤーとテーマのアトリビューション画像 */
export function Background() {
  const s = () => bgState.settings;
  return (
    <>
      <Show when={bgState.imageUrl}>
        <div
          class="bg-layer"
          style={{
            'background-image': `url("${bgState.imageUrl.replace(/"/g, '%22')}")`,
            'background-position': s().position,
            'background-size': s().size,
            'background-repeat': s().repeat,
          }}
        />
      </Show>
      <Show when={bgState.attribUrl}>
        <img class="attribution" src={bgState.attribUrl} alt="" draggable={false} />
      </Show>
    </>
  );
}
