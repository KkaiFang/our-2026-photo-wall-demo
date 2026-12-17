// The Pages build changes this flag; Docker and local deployment use the shared server.
window.PHOTO_WALL_CONFIG = {
  demo: true,
  // Bundled Christmas track; the browser loads it from this site.
  externalMusic: {
    src: './audio/jingle-bells-calm.mp3',
    title: '圣诞快乐 · Jingle Bells (Calm)',
    sourcePage: 'https://commons.wikimedia.org/wiki/File:Jingle_Bells_(Calm)_(ISRC_USUAN1100188).mp3'
  }
};
