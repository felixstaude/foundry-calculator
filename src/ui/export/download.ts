/** Saves a string or data URL as a file via a temporary link. */
export function download(filename: string, content: string, mime?: string) {
  const url = mime ? URL.createObjectURL(new Blob([content], { type: mime })) : content;
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  if (mime) setTimeout(() => URL.revokeObjectURL(url), 1000);
}
