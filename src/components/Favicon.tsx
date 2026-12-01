import { faviconUrl, letterIcon } from '../lib/chromeApi';

/** _favicon API のアイコン。読み込み失敗時は頭文字アイコン */
export function Favicon(props: { url: string; size: number }) {
  return (
    <img
      class="favicon"
      src={faviconUrl(props.url, props.size * 2)}
      width={props.size}
      height={props.size}
      alt=""
      draggable={false}
      onError={(e) => {
        const fallback = letterIcon(props.url);
        if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
      }}
    />
  );
}
