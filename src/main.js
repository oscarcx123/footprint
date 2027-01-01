const el = id => document.getElementById(id);
const editor = el('editor-panel');
const country = el(editor ? 'countryFilterEditor' : 'countryFilter');
const mobile = matchMedia('(pointer: coarse), (max-width: 700px)').matches;
const map = L.map('map', {zoomControl:false, doubleClickZoom:!!editor || !mobile}).setView([36,115],4);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  {maxZoom:19, attribution:'© OpenStreetMap'}).addTo(map);

let visits, index, sources, pending;
const layers = Object.create(null);
const active = new Map();
const dates = v => (v.dates || [v.date]).filter(Boolean);
const regionKey = Symbol('regionKey');
const regionName = Symbol('regionName');
const key = p => p[regionKey] ?? p.N03_007 ?? p.code ?? p.N03_001;
const title = p => p[regionName] || p.fullname || p.N03_004 || p.N03_003 || p.N03_001 || p.name;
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
  for (const {id,name,unit} of sources) {
    if (!included(id)) continue;
    if (id === 'jp') {
      rows.push(name + ' · 都道府县 ' + count([...new Set(Object.values(index))]),
        name + ' · 市区町村 ' + count(Object.keys(index)));
    } else {
      const ids = layers[id].getLayers().map(l => key(l.feature.properties));
      rows.push(name + ' · ' + (unit || '行政区') + ' ' + count(ids));
    }
  }
  el('stats').textContent = rows.join('\n');
}

let streetView = map.getZoom() >= 13;
let hovered;
function style(f) {
  const visited = active.has(key(f.properties));
  const over = hovered?.feature === f;
  return {
    color:visited ? '#d9534f' : '#3388ff',
    weight:over ? 2 : 1,
    fill:true,
    fillOpacity:streetView ? 0 : over ? .8 : visited ? .6 : .12
  };
}

function details(p, card = false) {
  const node = document.createElement('div');
  node.style.cssText = 'white-space:normal;overflow-wrap:anywhere';
  if (!card) node.style.cssText += ';width:max-content;max-width:min(360px,75vw);max-height:28vh;overflow:auto';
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

function bindRegion(f, layer) {
  const p = f.properties;
  const zoom = () => map.fitBounds(layer.getBounds(), {maxZoom:14});

  if (!mobile) {
    layer.on('mouseover mousemove', () => {
      if (dragging || hovered === layer) return;
      clearHover();
      hovered = layer;
      layer.setStyle(style(f));
      tooltip.setContent(details(p)).setLatLng(layer.getCenter()).openOn(map);
    });
    layer.on('mouseout remove', () => {
      if (hovered === layer) clearHover();
    });
  }
  layer.on('click', () => {
    if (editor) {
      if (key(p) == null) return;
      return edit(p);
    }
    if (!mobile) return zoom();
    el('detail').replaceChildren(details(p,true));
    el('detail').scrollTop = 0;
    el('card').hidden = false;
    el('zoom').onclick = () => { hide(); zoom(); };
  });
}

// Leaflet's bindTooltip queues one moveend callback per crossed polygon
// during a drag. Drive a single tooltip directly instead.
const tooltip = mobile ? null : L.tooltip();
let dragging = false;

function clearHover() {
  if (!hovered) return;
  const previous = hovered;
  hovered = null;
  tooltip.close();
  previous.setStyle(style(previous.feature));
}

if (!mobile) {
  map.on('dragstart', () => {
    dragging = true;
    clearHover();
  });
  map.on('dragend', () => { dragging = false; });
  map.getContainer().addEventListener('mouseleave', clearHover);
}

function hide() {
  if (editor) editor.style.display = 'none';
  else el('card').hidden = true;
  clearHover();
}

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(url);
  return response.json();
}

// Keep legacy keys for the two bundled datasets. New regions are scoped by manifest ID.
function prepareRegions(source, features) {
  const seen = new Set();
  for (const f of features) {
    const p = f.properties = {...f.properties};
    const label = source.nameField ? p[source.nameField] :
      p.fullname || p.name || p.NAME || p.NAME_1 || p.NAME_EN || p.Name || p.label;
    const raw = source.idField ? p[source.idField] :
      p.code ?? p.id ?? p.ID ?? p.CODE ?? p.CITYCODE ?? p.adcode ?? p.GID_1 ?? f.id ?? label;
    if (!['string','number'].includes(typeof raw) || !String(raw).trim() || seen.has(String(raw))) {
      throw Error(source.id + ' 缺少唯一的区域编号，请检查 idField');
    }
    seen.add(String(raw));
    p[regionKey] = source.id === 'cn' ? String(raw) : source.id + ':' + raw;
    p[regionName] = String(label || raw);
  }
}

async function load(source) {
  const {id,file} = source;
  const t = await json('geojson/' + file);
  const geo = t.objects ? topojson.feature(t,source.object ? t.objects[source.object] : Object.values(t.objects)[0]) : t;
  const features = geo.type === 'FeatureCollection' ? geo.features : [geo];
  if (id !== 'jp' && id !== 'pref') prepareRegions(source,features);
  layers[id] = L.geoJSON(features,{style,onEachFeature:bindRegion});
}

function sync() {
  const street = map.getZoom() >= 13;
  if (street !== streetView) {
    streetView = street;
    for (const layer of Object.values(layers)) layer.setStyle(style);
  }
  const japan = sources.find(s => s.id === 'jp');
  const fine = japan && included('jp') && (editor || map.getZoom() >= 7);
  if (fine && !layers.jp && !pending) {
    pending = load(japan).then(sync, error => {
      console.error(error);
      pending = null;
      alert('日本细边界加载失败，请缩放重试');
    });
  }
  const wanted = new Set(sources.filter(s => included(s.id)).map(s => s.id));
  if (wanted.has('jp') && !(fine && layers.jp)) {
    wanted.delete('jp');
    wanted.add('pref');
  }
  for (const [id,layer] of Object.entries(layers)) {
    if (wanted.has(id) && !map.hasLayer(layer)) map.addLayer(layer);
    if (!wanted.has(id) && map.hasLayer(layer)) { hide(); map.removeLayer(layer); }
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

function fitVisible() {
  const bounds = L.latLngBounds([]);
  for (const layer of Object.values(layers)) {
    if (map.hasLayer(layer)) bounds.extend(layer.getBounds());
  }
  if (bounds.isValid()) map.fitBounds(bounds, {maxZoom:14,animate:false});
}

async function init() {
  [visits,sources] = await Promise.all(['data/visits.json','geojson/manifest.json'].map(json));
  index = {};
  await Promise.all(sources.map(async source => {
    if (source.id !== 'jp') return load(source);
    [index] = await Promise.all([json('geojson/jp_index.json'),
      load(editor ? source : {id:'pref',file:'jp_prefecture.topojson'})]);
  }));
  for (const s of sources) country.add(new Option(s.name,s.id));
  country.onchange = () => {
    hide();
    sync();
    showStats();
    fitVisible();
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
  if (sources.some(s => !['cn','jp'].includes(s.id))) fitVisible();
}
init().catch(e => { console.error(e); alert('地图加载失败，请检查构建和网络'); });
