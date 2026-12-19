const fs = require('node:fs');
const path = require('node:path');
const out = process.env.MAP_DIST || path.join(__dirname, 'dist');
const geo = path.join(__dirname,'geojson');
const sources = JSON.parse(fs.readFileSync(path.join(geo,'manifest.json')));
const ids = new Set(['all','pref']);
if (!Array.isArray(sources) || !sources.length) throw Error('Empty manifest');
for (const {id,name,file} of sources) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id) ||
      !name || !file || !path.resolve(geo,file).startsWith(geo + path.sep) ||
      !fs.statSync(path.join(geo,file)).isFile()) {
    throw Error('Invalid manifest entry: ' + id);
  }
  ids.add(id);
}
for (const file of ['index.html', 'src/main.js', 'geojson']) {
  fs.cpSync(path.join(__dirname, file), path.join(out, file), {recursive:true});
}
fs.mkdirSync(path.join(out,'data'), {recursive:true});
fs.copyFileSync(process.env.MAP_VISITS || path.join(__dirname,'data/visits.json'), path.join(out,'data/visits.json'));

const japan = sources.find(s => s.id === 'jp');
if (japan) {
  fs.accessSync(path.join(geo,'jp_prefecture.topojson'));
  const topology = JSON.parse(fs.readFileSync(path.join(geo,japan.file)));
  const object = japan.object ? topology.objects[japan.object] : Object.values(topology.objects)[0];
  const index = {};
  for (const {properties:p} of object.geometries) {
    if (!p.N03_007) continue;
    if (!p.N03_001 || (index[p.N03_007] && index[p.N03_007] !== p.N03_001)) throw Error('Invalid prefecture');
    index[p.N03_007] = p.N03_001;
  }
  fs.writeFileSync(path.join(out,'geojson/jp_index.json'), JSON.stringify(index));
}
