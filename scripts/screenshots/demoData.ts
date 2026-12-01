// デモデータ（サイト名はブランド名のまま、フォルダ名と見出しを言語ごとに）
import type { Lang } from './config.ts';


export interface Names {
  work: string;
  dev: string;
  videos: string;
  news: string;
  shopping: string;
  archive: string;
  other: string;
  pinned: string;
  cloud: string;
  docs: string;
  readLater: string;
  copy: string;
  images: string;
  apps: string;
  /** Google アプリのグループの中身の名前（GOOGLE_DEMO と同じ順） */
  appNames: string[];
}

export const NAMES: Record<Lang, Names> = {
  ja: { work: '仕事', dev: '開発ツール', videos: '動画', news: 'ニュース', shopping: '買い物', archive: 'アーカイブ', other: '旅行', pinned: 'よく使う', cloud: 'クラウド', docs: 'ドキュメント', readLater: 'あとで読む', copy: 'ブックマークバーを、思いどおりのレイアウトに', images: '画像', apps: 'Google アプリ', appNames: ['マップ', 'YouTube', 'Gmail', 'ドライブ', 'カレンダー', '翻訳', 'フォト', 'ニュース', 'Keep'] },
  en: { work: 'Work', dev: 'Dev tools', videos: 'Videos', news: 'News', shopping: 'Shopping', archive: 'Archive', other: 'Travel', pinned: 'Daily', cloud: 'Cloud', docs: 'Docs', readLater: 'Read later', copy: 'Lay out your bookmarks bar the way you want', images: 'Images', apps: 'Google apps', appNames: ['Maps', 'YouTube', 'Gmail', 'Drive', 'Calendar', 'Translate', 'Photos', 'News', 'Keep'] },
  zh_CN: { work: '工作', dev: '开发工具', videos: '视频', news: '新闻', shopping: '购物', archive: '归档', other: '旅行', pinned: '常用', cloud: '云服务', docs: '文档', readLater: '稍后阅读', copy: '随心布局你的书签栏', images: '图片', apps: 'Google 应用', appNames: ['地图', 'YouTube', 'Gmail', '云端硬盘', '日历', '翻译', '相册', '新闻', 'Keep'] },
  zh_TW: { work: '工作', dev: '開發工具', videos: '影片', news: '新聞', shopping: '購物', archive: '封存', other: '旅遊', pinned: '常用', cloud: '雲端', docs: '文件', readLater: '稍後閱讀', copy: '隨心排列你的書籤列', images: '圖片', apps: 'Google 應用程式', appNames: ['地圖', 'YouTube', 'Gmail', '雲端硬碟', '日曆', '翻譯', '相簿', '新聞', 'Keep'] },
  ko: { work: '업무', dev: '개발 도구', videos: '동영상', news: '뉴스', shopping: '쇼핑', archive: '보관함', other: '여행', pinned: '자주 씀', cloud: '클라우드', docs: '문서', readLater: '나중에 읽기', copy: '북마크바를 원하는 대로 배치하세요', images: '이미지', apps: 'Google 앱', appNames: ['지도', 'YouTube', 'Gmail', '드라이브', '캘린더', '번역', '포토', '뉴스', 'Keep'] },
};

export type Site = [title: string, url: string];
export const S = {
  github: ['GitHub', 'https://github.com/'],
  stackoverflow: ['Stack Overflow', 'https://stackoverflow.com/'],
  mdn: ['MDN Web Docs', 'https://developer.mozilla.org/'],
  gitlab: ['GitLab', 'https://gitlab.com/'],
  aws: ['AWS', 'https://aws.amazon.com/'],
  gcloud: ['Google Cloud', 'https://cloud.google.com/'],
  azure: ['Azure', 'https://azure.microsoft.com/'],
  cloudflare: ['Cloudflare', 'https://www.cloudflare.com/'],
  vercel: ['Vercel', 'https://vercel.com/'],
  netlify: ['Netlify', 'https://www.netlify.com/'],
  ts: ['TypeScript', 'https://www.typescriptlang.org/'],
  react: ['React', 'https://react.dev/'],
  vue: ['Vue.js', 'https://vuejs.org/'],
  python: ['Python', 'https://www.python.org/'],
  rust: ['Rust', 'https://www.rust-lang.org/'],
  go: ['Go', 'https://go.dev/'],
  docker: ['Docker', 'https://www.docker.com/'],
  k8s: ['Kubernetes', 'https://kubernetes.io/'],
  nodejs: ['Node.js', 'https://nodejs.org/'],
  deno: ['Deno', 'https://deno.com/'],
  gmail: ['Gmail', 'https://mail.google.com/'],
  calendar: ['Google Calendar', 'https://calendar.google.com/'],
  drive: ['Google Drive', 'https://drive.google.com/'],
  slack: ['Slack', 'https://slack.com/'],
  notion: ['Notion', 'https://www.notion.so/'],
  zoom: ['Zoom', 'https://zoom.us/'],
  youtube: ['YouTube', 'https://www.youtube.com/'],
  netflix: ['Netflix', 'https://www.netflix.com/'],
  twitch: ['Twitch', 'https://www.twitch.tv/'],
  vimeo: ['Vimeo', 'https://vimeo.com/'],
  bbc: ['BBC News', 'https://www.bbc.com/news'],
  reuters: ['Reuters', 'https://www.reuters.com/'],
  hn: ['Hacker News', 'https://news.ycombinator.com/'],
  amazon: ['Amazon', 'https://www.amazon.com/'],
  ebay: ['eBay', 'https://www.ebay.com/'],
  etsy: ['Etsy', 'https://www.etsy.com/'],
  wikipedia: ['Wikipedia', 'https://www.wikipedia.org/'],
  maps: ['Google Maps', 'https://www.google.com/maps'],
  reddit: ['Reddit', 'https://www.reddit.com/'],
  spotify: ['Spotify', 'https://open.spotify.com/'],
  booking: ['Booking.com', 'https://www.booking.com/'],
  airbnb: ['Airbnb', 'https://www.airbnb.com/'],
  figma: ['Figma', 'https://www.figma.com/'],
} satisfies Record<string, Site>;

/** 右上の「Google アプリ」のグループの中身（NAMES.appNames と同じ順） */
export const GOOGLE_DEMO = [
  'https://www.google.com/maps',
  'https://www.youtube.com/',
  // Gmail・ドライブ・カレンダー・Keep は、ログインしていないプロファイルではファビコンが共通の G になる
  'https://mail.google.com/mail/',
  'https://drive.google.com/',
  'https://calendar.google.com/',
  'https://translate.google.com/',
  'https://photos.google.com/',
  'https://news.google.com/',
  'https://keep.google.com/',
];

export const ALL_URLS = [...new Set([...Object.values(S).map((s) => s[1]), ...GOOGLE_DEMO, 'https://www.google.com/imghp'])];

