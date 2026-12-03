export function idAt(view, offset) {
  let name = '';
  for (let i = 0; i < 4; i++) name += String.fromCharCode(view.getUint8(offset + i));
  return name;
}
