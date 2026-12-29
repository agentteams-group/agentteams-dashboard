export function isAudioName(name: string, mime?: string) {
  return mime?.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|oga|flac|aac|opus)$/i.test(name);
}

export function AudioPreview({ src, name }: { src: string; name: string }) {
  return <audio key={src} controls preload="none" aria-label={'播放 ' + name}
    className="my-2 h-10 w-full min-w-0 max-w-lg" src={src} />;
}
