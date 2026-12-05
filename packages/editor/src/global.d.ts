declare module '*?raw' {
  const content: string;
  export default content;
}

declare module '*.scss' {
  const content: { [className: string]: string };
  export default content;
}

declare module '*.glb' {
  const src: string;
  export default src;
}

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.webp' {
  const src: string;
  export default src;
}

declare module 'globe-threejs';

/** What a bundler tells the editing session about the build: development lines are logged in development only. */
interface ImportMeta {
  readonly env?: { readonly DEV?: boolean };
}
