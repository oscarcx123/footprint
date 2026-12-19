const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

// Fictional geometry; both codes intentionally overlap the bundled datasets.
const source = {id:'zz',name:'示例国',unit:'示范区',file:'fixture.geojson'};
const fixture = {type:'FeatureCollection',features:['27100','310101'].map((id,x)=>({
  type:'Feature',id,properties:{NAME:'虚构区'+x},
  geometry:{type:'Polygon',coordinates:[[[x,0],[x+1,0],[x+1,1],[x,1],[x,0]]]}
}))};
module.exports = {source,fixture};

async function check(editing) {
  let zoom = 4, fineLoads = 0, changes = 0, saved;
  const visible = new Set(), nodes = {};
  const map = {
    fitBounds(){},setView:()=>map, getZoom:()=>zoom, closeTooltip(){},
    on:(event,fn)=>map.update=fn, hasLayer:l=>visible.has(l),
    addLayer(l){changes++; visible.add(l)}, removeLayer(l){changes++; visible.delete(l)}
  };
  const context = vm.createContext({
    document:{getElementById:id=>id==='editor-panel' && !editing ? null :
      nodes[id] ||= {value:'all',add(){},style:{}},createElement:()=>({style:{},append(...children){
        this.textContent = (this.textContent || '') + children.map(c=>c.textContent ?? c).join('');
      }})},
    Option:class {},matchMedia:()=>({matches:true}),console,alert:assert.fail,
    fetch:async (url,opts)=>{
      if(url.endsWith('manifest.json')) return {ok:true,json:()=>[...JSON.parse(fs.readFileSync('dist/'+url)),source]};
      if(url.endsWith(source.file)) return {ok:true,json:()=>structuredClone(fixture)};
      if(opts) saved = JSON.parse(opts.body);
      if(url.includes('jp_municipalities')) fineLoads++;
      return {ok:true,json:()=>url.startsWith('data/') ?
        {'310101':{dates:['2097-12']},'27100':{dates:['2098-01'],note:'fictional sample'}} : JSON.parse(fs.readFileSync('dist/'+url))};
    },
    topojson:{feature:(t,obj)=>({type:"FeatureCollection",features:obj.geometries})},
    L:{latLngBounds:()=>({extend(){},isValid:()=>true}),map:()=>map,tileLayer:()=>({addTo(){}}),geoJSON:(features,options)=>{
      const items=features.map(feature=>{
        const item={feature,on:(event,fn)=>item[event]=fn};
        options.onEachFeature(feature,item);
        return item;
      });
      return {getBounds(){},getLayers:()=>items,setStyle(){}};
    }}
  });
  const run = code=>vm.runInContext(code,context);
  await run(fs.readFileSync('src/main.js','utf8'));
  const layers = run('layers');
  assert(visible.has(layers.zz));
  const region = layers.zz.getLayers()[0];
  assert.equal(run("key(layers.zz.getLayers()[0].feature.properties)"),'zz:27100');
  assert.equal(run("style(layers.zz.getLayers()[0].feature).fillOpacity"),.12);
  assert.equal(run("title(layers.zz.getLayers()[0].feature.properties)"),'虚构区0');
  assert.throws(()=>run("prepareRegions({id:'zz'},[{properties:{id:0}},{properties:{id:'0'}}])"));
  assert.equal(run("(()=>{const a=[{properties:{ref:0,label:'A'}}]; prepareRegions({id:'xx',idField:'ref'},a);return key(a[0].properties)})()"),'xx:0');
  const months = ['09','02','08','07','04','01','03','06','05'].map(m=>'2098-'+m);
  for (const [n,expected] of [
    [1,'2098-09'], [2,'2098-02, 2098-09'], [3,'2098-02, 2098-08, 2098-09'],
    [4,'2098-02, (2 more), 2098-09'], [9,'2098-01, (7 more), 2098-09']
  ]) assert.equal(run('formatDates('+JSON.stringify(months.slice(0,n))+')'),expected);
  assert.equal(fineLoads, Number(editing));
  if (editing) {
    assert(!layers.pref && visible.has(layers.jp));
    zoom=2; map.update();
    assert(visible.has(layers.jp));
    layers.jp.getLayers().find(i=>i.feature.properties.N03_007==='27100').click();
    nodes['field-note'].value='edited sample';
    await nodes.save.onclick();
    assert.equal(saved['27100'].note,'edited sample');
    assert.deepEqual(Object.keys(saved).sort(),['27100','310101']);
    region.click();
    nodes['field-dates'].value='2099-01';
    await nodes.save.onclick();
    assert.equal(saved['zz:27100'].dates[0],'2099-01');
    assert.equal(saved['27100'].note,'edited sample');
    return;
  }
  assert(visible.has(layers.pref));
  assert(nodes.stats.textContent.includes("示例国 · 示范区 0/2"));
  const p = "({properties:{N03_001:'大阪府'}})";
  assert.equal(run('style('+p+').color'),'#d9534f');
  assert.match(nodes.stats.textContent,/1\/47/);
  nodes.yearFilter.value='2097'; nodes.yearFilter.onchange();
  assert.equal(run('details('+p+'.properties).textContent'),'大阪府\n待探索');
  assert.equal(run('style('+p+').fillOpacity'),.12);
  assert.match(nodes.stats.textContent,/0\/1719/);
  nodes.yearFilter.value='2098'; nodes.yearFilter.onchange();
  assert.equal(run('details('+p+'.properties).textContent'),'大阪府\n已走过');
  assert.equal(run("details({N03_007:'27100',N03_003:'大阪市'}).textContent"),'大阪市\n2098-01\nfictional sample');
  run("visits['27100'].dates="+JSON.stringify([...months,'2097-03'])+";refresh()");
  assert.equal(run("details({N03_007:'27100',N03_003:'大阪市'}).textContent"),'大阪市\n2098-01, (7 more), 2098-09\nfictional sample');
  assert.equal(run("visits['27100'].dates.length"),10);
  zoom=6; map.update(); assert.equal(changes,3);
  zoom=7; map.update(); map.update(); await run('pending');
  assert(visible.has(layers.jp) && !visible.has(layers.pref));
  zoom=5; map.update(); zoom=8; map.update();
  assert.equal(fineLoads,1);
}
if (require.main === module) check(false).then(()=>check(true)).then(()=>console.log('Display and editor OK'));
