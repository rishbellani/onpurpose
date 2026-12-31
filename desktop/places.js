// Where a video can go, and the shape each place wants. Places that share a shape share one file.
export const SHAPES = {
  tall: { name: 'Vertical', aspect: '9:16' }, portrait: { name: 'Portrait', aspect: '4:5' },
  square: { name: 'Square', aspect: '1:1' }, wide: { name: 'Wide', aspect: '16:9' }, sound: { name: 'Audio', output: 'audio' },
};
export const PLACES = [
  { id: 'tiktok', name: 'TikTok', shape: 'tall', url: 'https://www.tiktok.com/upload' },
  { id: 'shorts', name: 'YouTube Shorts', shape: 'tall', url: 'https://studio.youtube.com/' },
  { id: 'reels', name: 'Instagram Reels', shape: 'tall', url: 'https://www.instagram.com/' },
  { id: 'snapchat', name: 'Snapchat', shape: 'tall', url: 'https://my.snapchat.com/' },
  { id: 'instagram', name: 'Instagram feed', shape: 'portrait', url: 'https://www.instagram.com/' },
  { id: 'facebook', name: 'Facebook', shape: 'portrait', url: 'https://www.facebook.com/' },
  { id: 'threads', name: 'Threads', shape: 'portrait', url: 'https://www.threads.com/' },
  { id: 'linkedin', name: 'LinkedIn', shape: 'square', url: 'https://www.linkedin.com/feed/' },
  { id: 'pinterest', name: 'Pinterest', shape: 'tall', url: 'https://www.pinterest.com/pin-creation-tool/' },
  { id: 'youtube', name: 'YouTube', shape: 'wide', url: 'https://studio.youtube.com/' },
  { id: 'x', name: 'X', shape: 'wide', url: 'https://x.com/compose/post' },
  { id: 'podcast', name: 'Podcast apps', shape: 'sound', url: null },
];
