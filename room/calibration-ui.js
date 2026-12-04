// 管理 B 轨时变校准的小段列表与参数（页面状态，不接触音频数据）
export function calibrationUI(refs) {
  const segments = [];
  function render() {
    refs.list.replaceChildren(...segments.map((seg, index) => {
      const item = document.createElement('li');
      item.textContent = `${seg.start.toFixed(3)} s – ${seg.end.toFixed(3)} s`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '移除';
      remove.onclick = () => { segments.splice(index, 1); render(); refs.onDirty?.(); };
      item.append(remove);
      return item;
    }));
  }
  function add() {
    const start = Number(refs.segStart.value);
    const end = Number(refs.segEnd.value);
    if (![start, end].every(Number.isFinite) || end <= start) throw Error('校准小段须填写有效的起止秒数，且终点晚于起点');
    segments.push({ start, end });
    refs.segStart.value = '';
    refs.segEnd.value = '';
    render();
  }
  function clear() {
    segments.length = 0;
    render();
  }
  function settings() {
    return {
      toleranceDb: Number(refs.tolerance.value),
      maxExtraDb: Number(refs.maxExtra.value),
      slewDbPerSecond: Number(refs.slew.value),
      segments: segments.map(seg => ({ ...seg }))
    };
  }
  refs.add.onclick = () => { add(); refs.onDirty?.(); };
  refs.clear.onclick = () => { clear(); refs.onDirty?.(); };
  refs.enabled.onchange = () => {
    refs.controls.hidden = !refs.enabled.checked;
    refs.onDirty?.();
  };
  return {
    enabled: () => refs.enabled.checked,
    segments: () => segments.map(seg => ({ ...seg })),
    settings,
    markStale: () => { refs.report.textContent = '小段或参数已变更，请重新校验'; },
    showReport(lines, ok) {
      refs.report.className = ok ? 'ok' : 'bad';
      refs.report.replaceChildren(...lines.map(text => {
        const p = document.createElement('p');
        p.textContent = text;
        return p;
      }));
    }
  };
}
