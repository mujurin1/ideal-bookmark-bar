import { createEffect, createSignal, on, onCleanup, onMount, type JSX } from 'solid-js';

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** 指定座標に表示し、画面外にはみ出さないよう位置調整するコンテナ */
export function Floating(props: { x: number; y: number; class: string; children: JSX.Element }) {
  let el!: HTMLDivElement;
  const [pos, setPos] = createSignal({ left: props.x, top: props.y });
  const place = () => {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({
      left: Math.round(clamp(props.x, 4, window.innerWidth - w - 4)),
      top: Math.round(clamp(props.y, 4, window.innerHeight - h - 4)),
    });
  };
  onMount(() => {
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    onCleanup(() => ro.disconnect());
  });
  createEffect(on(() => [props.x, props.y], place, { defer: true }));
  return (
    <div ref={el} class={props.class} style={{ left: `${pos().left}px`, top: `${pos().top}px` }}>
      {props.children}
    </div>
  );
}
