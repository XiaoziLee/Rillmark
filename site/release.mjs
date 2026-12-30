// Only the two public, verified Mac disk images belong on the download page.
export const repository = 'https://github.com/XiaoziLee/Rillmark';
export const homepage = 'https://xiaozilee.github.io/Rillmark/';
export const version = '0.33.37';
const builds = [
  ['arm64', 6104307, '70539687307f04c870b7d53d803991b798a39c2b44412a05a311607ebdddde1d'],
  ['x86_64', 6429621, 'd9ccb03f121d8a44fefc52bfc59acee26348b6d80fa00f699455b84cd18fa5d9'],
];
export const downloads = builds.map(([arch, bytes, hash]) => {
  const tag = `v${version}-macos-${arch}`;
  const file = `Rillmark-${version}-macOS-${arch}.dmg`;
  const url = `${repository}/releases/download/${tag}/${file}`;
  return {arch, file, url, bytes, hash, release: `${repository}/releases/tag/${tag}`};
});
