export function attachmentDescription(name: string, mime: string, bytes: number) {
  const extension = name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toUpperCase();
  const subtype = mime.split("/")[1]?.split(/[;+]/)[0];
  const kind = extension || (subtype && /^[a-z0-9]{1,10}$/i.test(subtype) ? subtype.toUpperCase() : "일반 파일");
  let size: string;
  if (bytes < 1024) size = bytes + " B";
  else if (bytes < 1024 * 1024) size = Math.ceil(bytes / 1024) + " KB";
  else size = (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return kind + " · " + size;
}
