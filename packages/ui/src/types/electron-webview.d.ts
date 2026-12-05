import type { DetailedHTMLProps, HTMLAttributes } from 'react';

export interface ElectronWebviewElement extends HTMLElement {
  src: string;
  partition: string;
  allowpopups: string | boolean;
  loadURL: (url: string) => Promise<void>;
  reload: () => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  getURL: () => string;
  getTitle: () => string;
  getWebContentsId: () => number;
  executeJavaScript?: (code: string, userGesture?: boolean) => Promise<unknown>;
}

type ElectronWebviewIntrinsicProps = DetailedHTMLProps<
  HTMLAttributes<ElectronWebviewElement>,
  ElectronWebviewElement
> & {
  src?: string;
  partition?: string;
  allowpopups?: string | boolean;
  preload?: string;
  disablewebsecurity?: string | boolean;
  useragent?: string;
};

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      webview: ElectronWebviewIntrinsicProps;
    }
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      webview: ElectronWebviewIntrinsicProps;
    }
  }
}

export {};
