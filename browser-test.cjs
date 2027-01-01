const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const path = require('node:path');

const fs = require('node:fs');
const {source,fixture} = require('./test.cjs');

async function check(browser, editor, dist, standalone=false) {
  const root = process.env.TEST_ENGINE || process.cwd();
  const port = '39873';
  const server = spawn(process.execPath, [path.join(root,'scripts/editor_server.js'), ...(editor ? [] : ['--preview'])],
    {env:{...process.env,PORT:port,MAP_DIST:dist,MAP_VISITS:path.join(dist,'data/visits.json')},windowsHide:true});
  const errors = [];
  let requests = 0;
  try {
    await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited')})]);
    const page = await browser.newPage(standalone ?
      {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {});
    page.on('pageerror',e=>errors.push(e.stack));
    page.on('dialog',async d=>{errors.push(d.message()); await d.dismiss()});
    await page.route('**/*',route=>{
      const u = new URL(route.request().url());
      if (u.hostname === 'unpkg.com') {
        const file = u.pathname.includes('topojson') ? 'topojson-client/dist/topojson-client.min.js' :
          'leaflet/dist/'+path.basename(u.pathname);
        return route.fulfill({path:require.resolve(file)});
      }
      if (u.hostname !== '127.0.0.1') return route.abort();

      if (u.pathname.includes('jp_municipalities')) requests++;
      return route.continue();
    });
    await page.goto('http://127.0.0.1:'+port);
    if (standalone) {
      await page.waitForFunction(()=>typeof layers!=='undefined' && layers.zz && map.hasLayer(layers.zz));
      assert.equal(await page.textContent('#stats'),'示例国 · 示范区 1/1');
      assert.deepEqual(await page.evaluate(()=>{
        const p = layers.zz.getLayers()[0].feature.properties;
        return [key(p),title(p),Object.keys(layers),map.getBounds().contains([.5,.5])];
      }),['zz:007','虚构区',['zz'],true]);
      await checkCard(page);
      assert.equal(requests,0);
      assert.deepEqual(errors,[]);
      await page.close();
      return;
    }
    await page.waitForFunction(()=>typeof layers!=='undefined' && layers.cn && map.hasLayer(layers.cn),null,{timeout:5000});
    await checkDrag(page);
    const measure = (id,name)=>page.evaluate(([id,name])=>{
      const layer = layers[id].getLayers().find(l=>title(l.feature.properties)===name);
      layer.fire('mouseover');
      const n = document.querySelector('.leaflet-tooltip').firstChild;
      const heading = n.querySelector('strong');
      const body = n.querySelector('span');
      if (id === 'pref' && n.textContent !== name+'\n'+(name==='大阪府'?'已走过':'待探索')) {
        throw Error('Expected exactly two lines for prefecture');
      }
      const weights = [heading,body].map(el=>getComputedStyle(el).fontWeight);
      const dated = name === '大阪市' || name === '上海市';
      const note = n.querySelector('div');
      if (dated && (parseFloat(getComputedStyle(body).fontSize) >= parseFloat(getComputedStyle(heading).fontSize)
          || getComputedStyle(body).color !== 'rgb(0, 0, 0)' || getComputedStyle(body).borderBottomWidth !== '0px')) {
        throw Error('Date typography');
      }
      if (name === '大阪市') {
        const css = getComputedStyle(note);
        if (css.borderTopWidth !== '1px' || css.fontWeight !== '400' || css.color !== 'rgb(38, 52, 67)' ||
            note.getBoundingClientRect().top <= body.getBoundingClientRect().bottom || n.scrollHeight <= n.clientHeight)
          throw Error('Long note layout');
      } else if (note) throw Error('Unexpected note');
      if (weights.join('/') !== (dated ? '700/500' : '700/400') || heading.textContent !== name ||
          heading.getClientRects().length !== 1 || body.children.length) {
        throw Error('Unexpected tooltip layout or weights: '+weights);
      }
      const result = [n.clientWidth,n.clientHeight,n.scrollWidth];
      layer.fire('mouseout');
      return result;
    },[id,name]);
    // Pick unvisited controls from the boundaries, without extra visit fixtures.
    const [control,region] = await page.evaluate(()=>['cn','pref'].map(id=>{
      const item = layers[id]?.getLayers().find(l=>{
        const p = l.feature.properties;
        return !active.has(key(p)) && title(p).length === 3;
      });
      return item && title(item.feature.properties);
    }));
    const short = await measure('cn',control);
    await measure('cn','上海市');
    if (!editor) {
      await measure('pref','大阪府');
      assert.deepEqual(await measure('pref',region),short);
    }
    const palette = await page.evaluate(()=>{
      const layer = layers.cn.getLayers().find(l=>!active.has(key(l.feature.properties)));
      return [layer.options.color,layer.options.fillOpacity];
    });
    assert.deepEqual(palette,['#3388ff',.12]);
    for (const z of [6,7,6,7,6]) {
      const state = await page.evaluate(async z=>{
        map.setView([34.69,135.50],z,{animate:false});
        await pending;
        return [!!layers.jp && map.hasLayer(layers.jp),!!layers.pref && map.hasLayer(layers.pref)];
      },z);
      console.log(z,state,errors);
      assert.deepEqual(errors,[]);
      assert.deepEqual(state,[editor || z>=7,!editor && z<7]);
      if (state[0]) {
        assert.deepEqual(await page.evaluate(()=>{
          const l = layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100');
          return [l.options.color,l.options.fillOpacity];
        }),['#d9534f',.6]);
        const [w,h,scroll] = await measure('jp','大阪市');
        console.log('long',w,h,scroll);
        assert(w>=160 && w<=420 && h<=205 && scroll<=w+1);
      }
    }
    assert(short[0]>=36 && short[1]<60);
    // Keep the real pointer over central Osaka throughout the zoom changes.
    await page.evaluate(()=>map.setView([34.69,135.50],12,{animate:false}));
    await page.waitForFunction(()=>document.elementFromPoint(640,360) ===
      layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100').getElement(),null,{timeout:4000});
    await page.mouse.move(640,360);
    for (const z of [12,13,14,12,13]) {
      const result = await page.evaluate(z=>{
        map.setZoom(z,{animate:false});
        const city = layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100');
        const svg = city.getElement();
        const other = layers.cn.getLayers().find(l=>!active.has(key(l.feature.properties)));
        return [document.elementFromPoint(640,360)===svg,+svg.getAttribute('stroke-width'),
          +svg.getAttribute('fill-opacity'),other.options.fillOpacity];
      },z);
      assert.deepEqual(result,[true,2,z>=13?0:.8,z>=13?0:.12]);
    }
    await page.mouse.click(640,360);
    if (editor) {
      assert.equal(await page.textContent('#panel-title'),'大阪市');
      await page.click('#close');
    } else await page.waitForFunction(()=>map.getZoom()<13);
    await page.mouse.move(10,10);
    await page.evaluate(()=>map.setZoom(12,{animate:false}));
    assert.equal(await page.evaluate(()=>layers.jp.getLayers().find(l=>l.feature.properties.N03_007==='27100').options.fillOpacity),.6);
    assert.equal(requests,1);
    await page.evaluate(()=>layers.cn.getLayers()[0].fire('mouseover'));
    await page.selectOption(editor?'#countryFilterEditor':'#countryFilter','cn');
    await page.locator('.leaflet-tooltip').first().waitFor({state:'detached',timeout:2000});
    if (!editor) await page.selectOption('#yearFilter','2099');
    assert.deepEqual(errors,[]);
    const filter = editor ? '#countryFilterEditor' : '#countryFilter';
    assert.equal(await page.evaluate(()=>map.hasLayer(layers.zz)),false);
    await page.selectOption(filter,'zz');
    await page.waitForFunction(()=>map.getBounds().contains([.5,.5]) && map.getZoom() >= 7);
    assert.deepEqual(await page.evaluate(()=>Object.keys(layers).filter(k=>map.hasLayer(layers[k]))),['zz']);
    if (editor) {
      await page.evaluate(()=>layers.zz.getLayers()[0].fire('click'));
      assert.equal(await page.inputValue('#field-dates'),'');
      await page.fill('#field-dates','2098-05');
      await page.fill('#field-note','fictional region');
      await page.click('#save');
      await page.waitForSelector('#save-status:visible');
      const saved = JSON.parse(fs.readFileSync(path.join(dist,'data/visits.json')));
      assert.equal(saved['zz:27100'].note,'fictional region');
      assert.equal(saved['27100'].dates[0],'2099');
      await page.reload();
      await page.waitForFunction(()=>typeof layers!=='undefined' && layers.zz && map.hasLayer(layers.zz));
      await page.evaluate(()=>layers.zz.getLayers()[0].fire('click'));
      assert.equal(await page.inputValue('#field-note'),'fictional region');
    } else {
      assert.equal(await page.textContent('#stats'),'示例国 · 示范区 0/2');
      await page.selectOption('#yearFilter','2098');
      assert.equal(await page.textContent('#stats'),'示例国 · 示范区 1/2');
      assert.deepEqual(await page.evaluate(()=>layers.zz.getLayers().map(l=>l.options.fillOpacity)),[.6,.12]);
      await page.selectOption(filter,'all');
      await page.waitForFunction(()=>map.getZoom()<7 && map.hasLayer(layers.pref));
      assert(await page.evaluate(()=>map.hasLayer(layers.cn) && map.hasLayer(layers.zz)));
    }
    assert.deepEqual(errors,[]);
    await page.close();
  } finally {if (server.exitCode === null) {server.kill(); await once(server,'exit')}}
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  const dist = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'map-test-'));
  try {
    for (const file of ['geojson','index.html','src']) {
      fs.cpSync(path.join('dist',file),path.join(dist,file),{recursive:true});
    }
    const manifest = path.join(dist,'geojson/manifest.json');
    fs.writeFileSync(manifest,JSON.stringify([...JSON.parse(fs.readFileSync(manifest)),source]));
    fs.writeFileSync(path.join(dist,'geojson',source.file),JSON.stringify(fixture));
    fs.mkdirSync(path.join(dist,'data'));
    fs.writeFileSync(path.join(dist,'data/visits.json'),JSON.stringify({
      '310101':{dates:['2098-03']},'27100':{dates:['2099'],note:'架空のテスト記録'.repeat(200)}
    }));
    await checkStandalone(browser,dist);
    await check(browser,true,dist);
    await check(browser,false,dist);
  } finally {
    await browser.close();
    fs.rmSync(dist,{recursive:true});
  }
})();

async function checkDrag(page) {
  await page.evaluate(async()=>{
    map.setView([34.69,135.50],9,{animate:false});
    await pending;
    map.options.inertia=false;
  });
  const state = () => page.evaluate(()=>[
    [...document.querySelectorAll('.leaflet-tooltip')].filter(n=>+getComputedStyle(n).opacity>0).length,
    layers.jp.getLayers().filter(l=>l.options.weight===2).length
  ]);
  const counts=[];
  for (const dx of [230,-230,190,-190]) {
    await page.mouse.move(640,360);
    await page.mouse.down();
    await page.mouse.move(640+dx,360,{steps:4});
    await page.waitForTimeout(250);
    counts.push(await state());
    await page.mouse.up();
    await page.mouse.move(641,360);
    await page.waitForTimeout(250);
    counts.push(await state());
  }
  console.log('Drag and hover',JSON.stringify(counts));
  for (const [i,pair] of counts.entries()) assert.deepEqual(pair,i%2 ? [1,1] : [0,0]);
  await page.mouse.move(10,10);
  await page.evaluate(()=>{map.options.inertia=true; map.setView([36,115],4,{animate:false})});
  await page.waitForTimeout(250);
  assert.deepEqual(await state(),[0,0]);
}

async function checkCard(page) {
  for (const [width,height] of [[390,844],[320,568],[844,390]]) {
    await page.setViewportSize({width,height});
    let shortLeft;
    for (const long of [false,true]) {
      await page.evaluate(long=>{
        map.invalidateSize({animate:false});
        map.setView([.5,.5],6,{animate:false});
        visits['zz:007'].note = long ? '虚构备注'.repeat(200)+'x'.repeat(300) : '';
        refresh();
      },long);
      await page.touchscreen.tap(width/2,height/2);
      await page.waitForSelector('#card:visible',{timeout:3000});
      // Rapid taps must not trigger Leaflet's synthetic double-click zoom.
      await page.touchscreen.tap(width/2,height/2);
      await page.touchscreen.tap(width/2,height/2);
      await page.waitForTimeout(350);
      assert(await page.isVisible('#card'));
      const metrics = await page.evaluate(()=>{
        const box = el('card').getBoundingClientRect();
        const text = el('detail');
        const top = text.scrollTop;
        text.scrollTop = text.scrollHeight;
        return [box.width,box.height,box.left,map.getZoom(),top,text.scrollTop,
          text.scrollWidth-text.clientWidth,el('close').getBoundingClientRect().bottom <= box.bottom];
      });
      const [w,h,left,z,top,scroll,overflow,buttons] = metrics;
      console.log('card',width,height,long,...metrics);
      assert(w <= width*.9+1 && h <= height*.34+1 && Math.abs(left-width*.04)<1);
      assert(z===6 && top===0 && overflow<=1 && buttons);
      if (!long) shortLeft = left;
      assert.equal(left,shortLeft);
      assert.equal(await page.locator('#detail').evaluate(n=>getComputedStyle(n).textAlign),'left');
      assert(long ? scroll>0 : w<230);
      await page.tap(long?'#zoom':'#close');
      assert(await page.isHidden('#card'));
      if (long) await page.waitForFunction(()=>map.getZoom()>6 && !map._animatingZoom && !map.getContainer().querySelector('.leaflet-zoom-anim'));
      else assert.equal(await page.evaluate(()=>map.getZoom()),6);
    }
  }
}

// Build a named TopoJSON object without either bundled country.
async function checkStandalone(browser, tmp) {
  const root = path.join(tmp,'standalone');
  const dist = path.join(root,'dist');
  for (const file of ['build.js','index.html','src/main.js']) {
    fs.cpSync(file,path.join(root,file));
  }
  const geo = path.join(root,'geojson');
  fs.mkdirSync(geo);
  const spec = {...source,file:'fixture.topojson',object:'zones',idField:'district_id',nameField:'district_name'};
  fs.writeFileSync(path.join(geo,'manifest.json'),JSON.stringify([spec]));
  fs.writeFileSync(path.join(geo,spec.file),JSON.stringify({
    type:'Topology',arcs:[fixture.features[0].geometry.coordinates[0]],
    objects:{unused:{type:'GeometryCollection',geometries:[]},zones:{type:'GeometryCollection',
      geometries:[{type:'Polygon',arcs:[[0]],properties:{district_id:'007',district_name:'虚构区'}}]}}
  }));
  const data = path.join(root,'visits.json');
  fs.writeFileSync(data,JSON.stringify({'zz:007':{dates:['2099-01']}}));
  require('node:child_process').execFileSync(process.execPath,[path.join(root,'build.js')],
    {env:{...process.env,MAP_DIST:dist,MAP_VISITS:data}});
  assert(!fs.existsSync(path.join(dist,'geojson/jp_index.json')));
  await check(browser,false,dist,true);
}
