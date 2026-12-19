const el = id => document.getElementById(id);
const editor = el('editor-panel');
const country = el(editor ? 'countryFilterEditor' : 'countryFilter');
const map = L.map('map', {zoomControl:false}).setView([36,115],4);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  {maxZoom:19, attribution:'© OpenStreetMap'}).addTo(map);

let visits, index, sources, pending;
const layers = {};
const active = new Map();
const dates = v => (v.dates || [v.date]).filter(Boolean);
const key = p => p.N03_007 || p.code || p.N03_001;
const title = p => p.fullname || p.N03_004 || p.N03_003 || p.N03_001 || p.name;
const included = id => country.value === 'all' || country.value === id;

function formatDates(matching) {
  const sorted = [...matching].sort();
  if (sorted.length < 4) return sorted.join(', ');
  return [sorted[0], '(' + (sorted.length - 2) + ' more)', sorted.at(-1)].join(', ');
}

function refresh() {
  const year = el('yearFilter')?.value || 'all';
  active.clear();
  for (const [id,v] of Object.entries(visits)) {
    const matching = dates(v).filter(d => year === 'all' || d.startsWith(year));
    if (!matching.length && !(year === 'all' && (v.name || v.note))) continue;
    active.set(id, {date:formatDates(matching), note:v.note?.trim()});
    const pref = index[id];
    if (pref) active.set(pref, {});
  }
  for (const layer of Object.values(layers)) layer.setStyle(style);
  showStats();
}

function showStats() {
  if (editor) return;
  const count = ids => ids.filter(id => active.has(id)).length + '/' + ids.length;
  const rows = [];
  if (included('cn')) rows.push('中国 · 市级行政区 ' + count(layers.cn.getLayers().map(l => key(l.feature.properties))));
  if (included('jp')) rows.push('日本 · 都道府县 ' + count([...new Set(Object.values(index))]),
    '日本 · 市区町村 ' + count(Object.keys(index)));
  el('stats').textContent = rows.join('\n');
}

let streetView = map.getZoom() >= 13;
let hovered;
function style(f) {
  const visited = active.has(key(f.properties));
  const over = hovered === f;
  return {
    color:visited ? '#d9534f' : '#3388ff',
    weight:over ? 2 : 1,
    fill:true,
    fillOpacity:streetView ? 0 : over ? .8 : visited ? .6 : .12
  };
}

function details(p) {
  const node = document.createElement('div');
  node.style.cssText = 'width:max-content;white-space:normal;overflow-wrap:anywhere;max-width:min(360px,75vw);max-height:28vh;overflow:auto';
  const heading = document.createElement('strong');
  heading.textContent = title(p);
  const visit = active.get(key(p));
  const body = document.createElement('span');
  body.style.display = 'block';
  body.textContent = visit?.date || (visit ? '已走过' : '待探索');
  if (visit?.date) {
    body.style.cssText = 'display:block;font-size:.94em;font-weight:500;color:#000;line-height:1.6';
  }
  node.append(heading, '\n', body);
  if (visit?.note) {
    const note = document.createElement('div');
    note.textContent = visit.note;
    note.style.cssText = 'white-space:pre-wrap;color:#263443;font-weight:400;line-height:1.55';
    if (visit.date) note.style.cssText += ';border-top:1px solid #dbe3eb;margin-top:5px;padding-top:5px';
    node.append('\n', note);
  }
  return node;
}

function bind(f, layer) {
  const p = f.properties;
  const zoom = () => map.fitBounds(layer.getBounds(), {maxZoom:14});
  const mobile = matchMedia('(pointer: coarse), (max-width: 700px)').matches;
  if (!mobile) {
    layer.bindTooltip(() => details(p));
    layer.on('mouseover', () => {
      hovered = f;
      layer.setStyle(style(f));
    });
    layer.on('mouseout remove', () => {
      if (hovered !== f) return;
      hovered = null;
      layer.setStyle(style(f));
    });
  }
  layer.on('click', () => {
    if (editor) {
      if (!p.code && !p.N03_007) return;
      return edit(p);
    }
    if (!mobile) return zoom();
    el('detail').replaceChildren(details(p));
    el('card').hidden = false;
    el('zoom').onclick = () => { hide(); zoom(); };
  });
}

const openTooltips = new Set();
map.on('tooltipopen', e => openTooltips.add(e.tooltip));
map.on('tooltipclose', e => openTooltips.delete(e.tooltip));

function hide() {
  if (editor) editor.style.display = 'none';
  else el('card').hidden = true;
  for (const tooltip of openTooltips) tooltip.close();
}

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url);
  return response.json();
}

async function load(id,file) {
  const t = await json('geojson/' + file);
  const geo = t.objects ? topojson.feature(t,Object.values(t.objects)[0]) : t;
  layers[id] = L.geoJSON(geo,{style,onEachFeature:bind});
}

function sync() {
  const street = map.getZoom() >= 13;
  if (street !== streetView) {
    streetView = street;
    for (const layer of Object.values(layers)) layer.setStyle(style);
  }
  const fine = included('jp') && (editor || map.getZoom() >= 7);
  if (fine && !layers.jp && !pending) {
    pending = load('jp',sources.find(s => s.id === 'jp').file).then(sync, error => {
      console.error(error);
      pending = null;
      alert('日本细边界加载失败，请缩放重试');
    });
  }
  const wanted = {cn:included('cn'), pref:included('jp') && !(fine && layers.jp), jp:fine};
  for (const [id,layer] of Object.entries(layers)) {
    if (wanted[id] && !map.hasLayer(layer)) map.addLayer(layer);
    if (!wanted[id] && map.hasLayer(layer)) { hide(); map.removeLayer(layer); }
  }
}

function edit(p) {
  const id = key(p);
  const v = visits[id] || {};
  editor.style.display = 'block';
  el('panel-title').textContent = title(p);
  el('field-name').value = v.name || title(p);
  el('field-dates').value = dates(v).join(',');
  el('field-note').value = v.note || '';
  el('save-status').style.display = 'none';
  el('save').onclick = async () => {
    const next = {...visits};
    const list = el('field-dates').value.split(',').map(s => s.trim()).filter(Boolean);
    const note = el('field-note').value.trim();
    if (list.length || note) next[id] = {name:el('field-name').value.trim(),dates:list,note};
    else delete next[id];
    el('save').disabled = true;
    try {
      const res = await fetch('/save-visits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)});
      if (!res.ok) throw Error();
      visits = next;
      refresh();
      el('save-status').textContent = next[id] ? '已保存' : '已删除';
      el('save-status').style.display = 'block';
    } catch { alert('保存失败，请检查本地服务'); }
    finally { el('save').disabled = false; }
  };
}

async function init() {
  [visits,index,sources] = await Promise.all(['data/visits.json','geojson/jp_index.json','geojson/manifest.json'].map(json));
  await Promise.all([load('cn',sources.find(s => s.id === 'cn').file),editor ? load('jp',sources.find(s => s.id === 'jp').file) : load('pref','jp_prefecture.topojson')]);
  for (const s of sources) country.add(new Option(s.name,s.id));
  country.onchange = () => {
    hide();
    sync();
    showStats();
    map.fitBounds(L.featureGroup(Object.values(layers).filter(l => map.hasLayer(l))).getBounds());
  };
  el('close').onclick = hide;
  if (!editor) {
    const years = Object.values(visits).flatMap(dates).filter(d => /^\d{4}/.test(d)).map(d => d.slice(0,4));
    for (const y of [...new Set(years)].sort()) el('yearFilter').add(new Option(y,y));
    el('yearFilter').onchange = () => { hide(); refresh(); };
  }
  refresh();
  sync();
  map.on('zoomend',sync);
}
init().catch(e => { console.error(e); alert('地图加载失败，请检查构建和网络'); });
