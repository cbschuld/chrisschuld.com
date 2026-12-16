export interface Product {
  name: string;
  description: string;
  url?: string;
  logo?: string;
  mono: string;
  /** Hidden until its description and link are filled in. */
  hidden?: boolean;
}

// Shown in this order on the home page and /products/.
export const products: Product[] = [
  { name: 'JobPilot', mono: 'JP', url: 'https://jobpilot.io', logo: '/assets/img/products/jobpilot.svg', description: 'Job scheduling for field service companies.' },
  { name: 'Ring Studio', mono: 'RS', url: 'https://ringstudio.io', logo: '/assets/img/products/ringstudio.svg', description: 'A cloud phone system for small teams: web dialer, desktop and iOS apps, and call widgets for Wix and Shopify.' },
  { name: 'HelpPilot', mono: 'HP', url: 'https://helppilot.io', logo: '/assets/img/products/helppilot.svg', description: 'Live chat, a shared inbox and a knowledge base for small SaaS teams. The AI answers first and hands off to your team when it can\'t help.' },
  { name: 'Anticipated I/O', mono: 'A', url: 'https://anticipated.io', logo: '/assets/img/products/anticipated.svg', description: 'Schedule millions of time-based events and get a message to your app when each one fires.' },
  { name: 'Six Degrees', mono: '6°', url: 'https://getsixdegrees.com', logo: '/assets/img/products/sixdegrees.svg', description: 'A daily word puzzle: find the hidden thread that connects a set of phrases.' },
  { name: 'Point Wars', mono: 'PW', url: 'https://pointwars.com', logo: '/assets/img/products/pointwars.svg', description: 'Log wins, losses and scores across any game, with stats, leaderboards and rivalries.' },
  { name: 'MarkedPDF', mono: 'M↓', url: 'https://markedpdf.com', logo: '/assets/img/products/markedpdf.png', description: 'A macOS app that turns Markdown into polished PDFs with themes and live preview.' },
  { name: 'CreateID', mono: 'ID', url: 'https://createid.net', logo: '/assets/img/products/createid.svg', description: 'Generate unique identifiers instantly.' },
  { name: 'ShowMyInfo', mono: 'SM', url: 'https://showmyinfo.net', logo: '/assets/img/products/showmyinfo.svg', description: 'See what the web sees about you.' },
  { name: 'imgbt', mono: 'im', url: 'https://imgbt.com', logo: '/assets/img/products/imgbt.svg', description: 'Upload, transform and deliver images, PDFs and files from 300+ edge nodes with zero egress fees.' },
  { name: 'PassThePass', mono: 'PP', hidden: true, url: 'https://passthepass.chrisschuld.com', description: 'Send a password or file through a one-time link that burns after reading.' },
];

export const visibleProducts = products.filter((p) => !p.hidden);
