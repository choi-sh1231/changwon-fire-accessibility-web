'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const names = ['changwon_admdong.geojson','area_summary.json','screening.json','fire_centers.json','p2_candidates.json','p2_two_point.json','metadata.json'];
  const scenarios = ['conservative','base','optimistic'];
  const labels = {conservative:'보수적 가정',base:'기준 가정',optimistic:'낙관적 가정'};
  const commonDefinition='도로망 경로가 있고 건물–도로망 연결 거리 500m 이하이며, 보수적·기준·낙관적 속도 가정 모두에서 모형상 5분을 초과한 건축물';
  const p2Caution='기존 26개 거점에 가상 대응거점을 추가했을 때의 모형상 변화를 살펴보는 결과입니다. 부지·비용·인력·운영 가능성은 검토하지 않았습니다.';
  const interpretations={
    'P2-1':'대산면과 동읍에서 모형상 5분 이내로 새로 분류되는 건축물이 나타납니다.',
    'P2-2':'구산면과 현동에 변화가 집중되며, 새로 5분 이내가 되는 건축물 수는 다른 후보보다 상대적으로 적습니다.',
    'P2-3':'북면에 변화가 집중되며, 속도 가정에 따라 새로 5분 이내가 되는 건축물 수 차이가 비교적 큽니다.',
    'P2-4':'진전면에 변화가 집중되며, 세 속도 가정에서 새로 5분 이내가 되는 건축물 수가 상대적으로 안정적입니다.'
  };
  const number = (n,d=0) => n == null ? '자료 없음' : Number(n).toLocaleString('ko-KR',{minimumFractionDigits:d,maximumFractionDigits:d});
  const percent = n => n == null ? '자료 없음' : number(n*100,1)+'%';
  const esc = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const metrics = {
    c_rate:{label:'공통 접근취약 건축물 비율',description:'도로망 경로·연결 거리 기준을 충족하고, 세 속도 가정 모두에서 모형상 5분을 초과한 건축물의 비율',value:a=>a.c_rate,format:percent,range:[0,1]},
    c_count:{label:'공통 접근취약 건축물 수',description:'도로망 경로·연결 거리 기준을 충족하고, 세 속도 가정 모두에서 모형상 5분을 초과한 건축물 수',value:a=>a.c_count,format:n=>number(n)+'동'},
    base:{label:'기준 가정 접근취약 비율',description:'기준 속도 가정에서 모형상 5분 초과 또는 도로망 경로가 없는 건축물의 비율',value:a=>a.scenarios.base.vulnerable_rate,format:percent,range:[0,1]},
    distance:{label:'도로망 거리 90백분위(P90)',description:'거리 분석대상 건축물의 90%가 기존 대응거점까지 이 거리 이내에 위치합니다.',value:a=>a.network_distance_p90_m/1000,format:n=>number(n,2)+' km'}
  };
  const state = {mode:'area',metric:'c_rate',area:null,candidate:null,two:false};
  let data, map, boundaries, centers, candidates, allBounds;
  let areaByCode, properties, layerByCode, markerById;

  function color(value) {
    const m=metrics[state.metric], [min,max]=m.range;
    const t=Math.max(0,Math.min(1,(value-min)/(max-min||1)));
    return '#'+[237,244,245].map((v,i)=>Math.round(v+([18,85,116][i]-v)*t).toString(16).padStart(2,'0')).join('');
  }
  function style(feature) {
    const selected=state.mode==='area'&&state.area===feature.id;
    return {color:selected?'#b36519':'#7a9aa6',weight:selected?3:0.8,fillOpacity:state.mode==='area'?0.92:0.5,fillColor:state.mode==='area'?color(metrics[state.metric].value(areaByCode.get(feature.id))):'#dce7e9'};
  }
  function updateMap() {
    boundaries.setStyle(style);
    if(state.mode==='area'&&state.area) layerByCode.get(state.area).bringToFront();
    for(const [code,layer] of layerByCode) {
      const text=properties.get(code).admdong_name;
      layer.setTooltipContent(esc(text)+(state.mode==='area'?' · '+metrics[state.metric].format(metrics[state.metric].value(areaByCode.get(code))):''));
      layer.getElement()?.setAttribute('aria-pressed',String(state.area===code&&state.mode==='area'));
    }
    document.querySelectorAll('.screening-item').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.area===state.area)));
    document.querySelectorAll('[data-candidate]').forEach(b=>b.setAttribute('aria-pressed',String(!state.two&&b.dataset.candidate===state.candidate)));
    $('two-point').setAttribute('aria-pressed',String(state.two));
    for(const [id,marker] of markerById) marker.getElement()?.classList.toggle('is-selected',state.two?data.two.combination.includes(id):state.candidate===id);
    updateLegend();
  }
  function updateLegend() {
    if(state.mode==='p2') {
      $('map-title').textContent='가상 대응거점 후보영역';
      $('map-kicker').textContent='기존 26개 거점 + 탐색적 후보 4개';
      $('map-note').textContent='별 마커 또는 후보 목록을 선택하세요.';
      $('metric-description').textContent='반복 출현한 후보영역에 가상 거점을 추가했을 때의 결과를 살펴봅니다.';
      $('legend').innerHTML='<div class="marker-legend"><span><i class="legend-dot"></i>기존 119안전센터</span><span><span class="legend-star">★</span>가상 대응거점</span></div><p class="scope-note">영역의 색은 행정경계 표시이며 개선 범위나 도달권이 아닙니다.</p>';
      return;
    }
    const m=metrics[state.metric];
    $('map-title').textContent=m.label;
    $('metric-description').textContent=m.description;
    $('map-kicker').textContent='55개 행정동 · 확정 결과';
    $('map-note').textContent='행정동을 클릭해 상세 결과를 확인하세요.';
    $('legend').innerHTML=`<div class="legend-top"><strong>${esc(m.label)}</strong><span>연속색은 지표 값이며 위험등급이 아닙니다.</span></div><div class="gradient"></div><div class="legend-ends"><span>${m.format(m.range[0])}</span><span>${m.format(m.range[1])}</span></div>`;
  }
  function definition(fold=false) { const content=`<strong>공통 접근취약 건축물(C형)이란?</strong>${commonDefinition}`;return fold?`<details class="help"><summary>공통 접근취약 건축물의 분석 기준</summary><p>${content}</p></details>`:`<div class="help">${content}</div>`; }
  function welcome() {
    $('detail').innerHTML=`<p class="eyebrow">지역 결과 살펴보기</p><h2>어느 지역을 살펴볼까요?</h2><p class="muted">지도에서 행정동을 클릭하거나 아래 지역 비교 목록을 선택하세요. 세 속도 가정의 결과를 함께 확인할 수 있습니다.</p>${definition()}`;
  }
  function areaDetail(code,focus=false) {
    const a=areaByCode.get(code), p=properties.get(code), rates=scenarios.map(s=>a.scenarios[s].vulnerable_rate);
    $('detail').innerHTML=`<h2>${esc(p.admdong_name)}</h2><p class="region-meta">${esc(p.district)}</p><div class="lead-result"><span>공통 접근취약 건축물 비율</span><strong>${percent(a.c_rate)}</strong></div><dl class="stats"><div><dt>전체 건축물</dt><dd>${number(a.total_buildings)}<small> 동</small></dd></div><div><dt>공통 접근취약 건축물</dt><dd>${number(a.c_count)}<small> 동</small></dd></div></dl><div class="table-wrap"><table><caption>세 속도 가정의 모형상 결과</caption><thead><tr><th scope="col">속도 가정</th><th scope="col">5분 이내<br>(동)</th><th scope="col">접근 비율</th><th scope="col">5분 초과 또는<br>경로 없음</th></tr></thead><tbody>${scenarios.map(s=>`<tr class="${s==='base'?'base-row':''}"><td>${labels[s]}</td><td>${number(a.scenarios[s].within_5min_count)}</td><td>${percent(a.scenarios[s].accessible_rate)}</td><td>${percent(a.scenarios[s].vulnerable_rate)}</td></tr>`).join('')}</tbody></table></div><p class="definition">비율은 해당 행정동 전체 건축물 기준입니다.<br>모형상 결과이며 실제 출동시간을 의미하지 않습니다.</p><div class="distance-row"><span>도로망 거리<br>90백분위(P90)</span><strong>${number(a.network_distance_p90_m/1000,2)} <small>km</small></strong></div><p class="definition">거리 분석대상 ${number(a.distance_population)}동의 90%가 기존 대응거점까지 이 거리 이내에 위치합니다. 도로망 경로가 있고 연결 거리 500m 이하인 건축물이 대상입니다.</p><p class="description">세 속도 가정의 모형상 취약 비율은 ${percent(Math.min(...rates))}~${percent(Math.max(...rates))} 범위입니다.</p>${definition(true)}`;
    if(focus) $('detail').focus({preventScroll:true});
  }
  function selectArea(code,focus=false) {
    if(!areaByCode.has(code)) return;
    state.area=code;
    if(state.mode!=='area') setMode('area');
    areaDetail(code,focus);updateMap();
    map.fitBounds(layerByCode.get(code).getBounds(),{padding:[32,32],maxZoom:13,animate:false});
  }
  function scenarioTable(effects) {
    return `<div class="table-wrap"><table class="p2-table"><caption>세 속도 가정의 모형상 변화</caption><thead><tr><th>속도 가정</th><th>접근취약 →<br>5분 이내<br>(동)</th><th>전체 신규<br>5분 접근<br>(동)</th><th>접근률<br>변화<br>(%p)</th><th>C형 중<br>신규 접근 비율</th></tr></thead><tbody>${scenarios.map(s=>{const e=effects[s];return `<tr class="${s==='base'?'base-row':''}"><td>${labels[s]}</td><td>${number(e.improved_c)}</td><td>${number(e.newly_accessible)}</td><td>+${number(e.accessibility_change_pp,2)}</td><td>${percent(e.c_reduction_rate)}</td></tr>`;}).join('')}</tbody></table></div><p class="definition">전체 신규 5분 접근은 도시 전체 기준입니다.<br>공통 접근취약 건축물 중 신규 접근 비율은 기존 45,587동 기준입니다.</p>`;
  }
  function candidateDetail(id,focus=false) {
    const p=data.ps.candidates.find(x=>x.id===id);
    state.candidate=id;state.two=false;
    $('detail').innerHTML=`<h2>${esc(p.area_name)} 가상 대응거점</h2><p class="region-meta">분석 ID ${esc(p.id)} · ${esc(p.district)}</p><p class="description">${interpretations[id]}</p><div class="recurrence"><p>9개 후보 생성 조건 중 <strong>${p.recurrence_parameter.n}개</strong>에서 반복 출현</p><p>9개 격자 시작점 조건 중 <strong>${p.recurrence_origin.n}개</strong>에서 반복 출현</p></div><p class="definition">반복성은 정확한 지점이 아닌 후보영역 기준입니다.${id==='P2-4'?'<br>진전면은 3km 격자 조건에서는 나타나지 않았습니다.':''}</p><div class="lead-result compact"><span>기준 가정에서 공통 접근취약 건축물</span><strong>${number(p.scenarios.base.improved_c)}<small>동</small></strong><span>새롭게 모형상 5분 이내에 포함</span></div>${scenarioTable(p.scenarios)}<div class="impact-heading"><h3>새로 5분 이내가 된 건축물의 분포 지역</h3><div><label for="impact-scenario">속도 가정</label><select id="impact-scenario">${scenarios.map(s=>`<option value="${s}" ${s==='base'?'selected':''}>${labels[s]}</option>`).join('')}</select></div></div><div id="affected" class="affected-list"></div><details class="connection-details"><summary>거점 위치와 도로망 연결 정보</summary><dl class="facts"><dt>최근접 기존센터</dt><dd>${esc(p.nearest_center_name)}</dd><dt>기존센터 직선거리</dt><dd>${number(p.nearest_center_km,2)} km</dd><dt>대표 건물–도로망 연결 거리</dt><dd>${number(p.node_snap_m,2)} m</dd></dl></details><p class="caution">${p2Caution}</p>`;
    $('impact-scenario').addEventListener('change',()=>affected(p));affected(p);updateMap();
    if(focus)$('detail').focus({preventScroll:true});
  }
  function affected(p) {
    const s=$('impact-scenario').value;
    $('affected').innerHTML=p.scenarios[s].affected_areas.map(a=>`<button type="button" data-area="${a.admdong_code}">${esc(properties.get(a.admdong_code).admdong_name)} · ${number(a.improved_c)}동 ↗</button>`).join('');
  }
  function twoPoint() {
    state.two=true;state.candidate=null;
    const e=data.two.scenarios.base;
    $('detail').innerHTML=`<h2>대산면 + 진전면</h2><p class="region-meta">가상 대응거점 2곳 추가 예시</p><p class="description">서로 떨어진 두 접근취약 지역을 함께 살펴보기 위한 예시입니다. 최적 조합을 의미하지 않습니다.</p><div class="lead-result compact"><span>기준 가정의 모형상 접근률 변화</span><strong>+${number(e.accessibility_change_pp,2)}<small>%p</small></strong><span>공통 접근취약 건축물 ${number(e.improved_c)}동이 새로 모형상 5분 이내에 포함</span></div>${scenarioTable(data.two.scenarios)}<p class="caution">${p2Caution}</p>`;
    updateMap();map.fitBounds(allBounds,{padding:[16,16],animate:false});$('detail').focus({preventScroll:true});
  }
  function setMode(mode) {
    state.mode=mode;
    for(const m of ['area','p2']) {$('tab-'+m).setAttribute('aria-selected',String(mode===m));$('tab-'+m).tabIndex=mode===m?0:-1;}
    $('metric-control').hidden=mode==='p2';$('screening-section').hidden=mode==='p2';$('p2-section').hidden=mode==='area';
    if(mode==='p2') {
      centers.addTo(map);candidates.addTo(map);
      if(state.two) twoPoint(); else if(state.candidate) candidateDetail(state.candidate); else $('detail').innerHTML=`<p class="eyebrow">가상 추가 시나리오</p><h2>거점을 추가하면 어떻게 달라질까요?</h2><p class="muted">지도 위 별 또는 위의 후보영역을 선택하세요. 세 속도 가정의 개선 결과와 후보영역의 반복성을 함께 보여줍니다.</p><p class="caution">${p2Caution}</p>`;
      map.fitBounds(allBounds,{padding:[16,16],animate:false});
    } else {
      centers.remove();candidates.remove();
      if(state.area) areaDetail(state.area);else welcome();
    }
    updateMap();
  }
  function districtLabels() {
    // Display-only area-weighted centroids of the existing, non-overlapping polygons.
    // Work in the map projection; no metrics, assignments, or exported data are changed.
    const sums=new Map();
    for(const f of data.geo.features) {
      const polygons=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
      const key=f.properties.district, sum=sums.get(key)||[0,0,0];
      for(const polygon of polygons) for(let r=0;r<polygon.length;r++) {
        const ring=polygon[r].map(([lon,lat])=>L.CRS.EPSG3857.project(L.latLng(lat,lon)));
        let cross=0,x=0,y=0;
        for(let j=0;j<ring.length-1;j++) {const a=ring[j],b=ring[j+1],v=a.x*b.y-b.x*a.y;cross+=v;x+=(a.x+b.x)*v;y+=(a.y+b.y)*v;}
        if(Math.abs(cross)<1)continue;
        const weight=Math.abs(cross)*(r===0?1:-1);
        sum[0]+=x/(3*cross)*weight;sum[1]+=y/(3*cross)*weight;sum[2]+=weight;
      }
      sums.set(key,sum);
    }
    map.createPane('districtLabels');map.getPane('districtLabels').style.zIndex='450';map.getPane('districtLabels').style.pointerEvents='none';
    for(const [name,[x,y,w]] of sums)if(w>0)L.marker(L.CRS.EPSG3857.unproject(L.point(x/w,y/w)),{pane:'districtLabels',interactive:false,keyboard:false,icon:L.divIcon({className:'district-label',html:esc(name),iconSize:[76,22],iconAnchor:[38,11]})}).addTo(map);
  }
  function initialize(values) {
    if(!window.L) throw new Error('로컬 Leaflet 파일을 불러오지 못했습니다.');
    data={geo:values[0],areas:values[1],screen:values[2],centers:values[3],ps:values[4],two:values[5],meta:values[6]};
    if(data.geo.features.length!==55||data.areas.areas.length!==55||data.centers.centers.length!==26||data.ps.candidates.length!==4||data.screen.items.length!==6) throw new Error('데이터 개수가 확정 계약과 다릅니다.');
    if(values.slice(1).some(x=>x.schema_version!=='1.0.0'))throw new Error('지원하지 않는 데이터 버전입니다.');
    areaByCode=new Map(data.areas.areas.map(a=>[a.admdong_code,a]));properties=new Map(data.geo.features.map(f=>[f.id,f.properties]));layerByCode=new Map();markerById=new Map();
    for(const m of Object.values(metrics)) if(!m.range){const vs=data.areas.areas.map(m.value);m.range=[Math.min(...vs),Math.max(...vs)];}
    $('explorer').hidden=false;
    if(map)map.remove();
    map=L.map('map',{zoomControl:true,attributionControl:true,zoomAnimation:false,fadeAnimation:false,zoomSnap:0.1}).setView([35.2,128.55],10);
    map.attributionControl.addAttribution('경계: SGIS · 분석 도로망: © OpenStreetMap contributors');
    boundaries=L.geoJSON(data.geo,{style,onEachFeature:(feature,layer)=>{
      layerByCode.set(feature.id,layer);layer.bindTooltip(esc(feature.properties.admdong_name),{sticky:true});
      layer.on('click',()=>{if(state.mode==='area')selectArea(feature.id,true);});
      layer.on('mouseover',()=>{if(state.mode==='area'&&state.area!==feature.id)layer.setStyle({weight:2});});
      layer.on('mouseout',()=>layer.setStyle(style(feature)));
    }}).addTo(map);
    allBounds=boundaries.getBounds();map.fitBounds(allBounds,{padding:[16,16]});districtLabels();
    for(const [cd,layer] of layerByCode){const el=layer.getElement();el.setAttribute('tabindex','0');el.setAttribute('role','button');el.setAttribute('aria-label',properties.get(cd).admdong_name+' 상세 보기');el.addEventListener('keydown',e=>{if(state.mode==='area'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();selectArea(cd,true);}});}
    centers=L.layerGroup(data.centers.centers.map(c=>L.marker([c.lat,c.lon],{icon:L.divIcon({className:'center-marker',iconSize:[12,12]}),title:c.name,alt:c.name,keyboard:true}).bindPopup(esc(c.name))));
    candidates=L.layerGroup(data.ps.candidates.map(p=>{const marker=L.marker([p.lat,p.lon],{icon:L.divIcon({className:'candidate-marker',html:'<span class="candidate-symbol">★</span>',iconSize:[32,32],iconAnchor:[16,16]}),title:p.area_name+' 가상 대응거점',alt:p.area_name+' 가상 대응거점',keyboard:true,zIndexOffset:1000}).bindTooltip(esc(p.area_name),{permanent:true,direction:'right',offset:[13,0],className:'p2-label'}).on('click',()=>candidateDetail(p.id,true));markerById.set(p.id,marker);return marker;}));
    $('screening-list').innerHTML=data.screen.items.map(x=>{const p=properties.get(x.admdong_code),a=areaByCode.get(x.admdong_code);return `<button class="screening-item" type="button" data-area="${x.admdong_code}" aria-pressed="false"><span><strong>${esc(p.admdong_name)}</strong><small>${esc(p.district)}</small></span><span class="list-value">${percent(a.c_rate)}<small>공통 접근취약 건축물 ${number(a.c_count)}동</small></span></button>`;}).join('');
    $('candidate-list').innerHTML=data.ps.candidates.map(p=>`<button type="button" data-candidate="${p.id}" aria-pressed="false"><strong>${esc(p.area_name)}</strong><span>분석 ID ${p.id}</span></button>`).join('');
    const c=data.meta.counts;
    $('city-summary').innerHTML=`도시 전체 건축물 <strong>${number(c.city_buildings)}동</strong> · 공통 접근취약 건축물(C형) <strong>${number(c.city_c)}동</strong>`;
    $('assigned-note').textContent=`지도 배정 ${number(c.assigned_buildings)}동 · 공통 접근취약 건축물 ${number(c.assigned_c)}동. 미배정 ${c.unassigned_buildings}동(공통 접근취약 건축물 ${c.unassigned_c}동)은 도시 전체 수에만 포함합니다.`;
    $('metric').value=state.metric;
    setMode(state.mode);
    requestAnimationFrame(()=>map.invalidateSize());
  }
  async function load() {
    $('load-state').hidden=false;$('retry').hidden=true;$('explorer').hidden=true;
    $('load-state').querySelector('strong').textContent='확정된 결과를 불러오는 중입니다.';
    $('load-state').querySelector('p').textContent='55개 행정동 경계와 요약 데이터를 준비합니다.';
    try {
      const values=await Promise.all(names.map(async name=>{try{const response=await fetch('./data/'+name);if(!response.ok)throw new Error('HTTP '+response.status);return await response.json();}catch(e){console.error('Data load failed:',name,e);throw new Error(name+' 파일을 불러오지 못했습니다.');}}));
      initialize(values);$('load-state').hidden=true;
    } catch(error) {
      console.error('Explorer initialization failed:',error);
      $('explorer').hidden=true;$('load-state').querySelector('strong').textContent='결과를 표시할 수 없습니다.';$('load-state').querySelector('p').textContent=error.message+' 연결 상태를 확인한 후 다시 시도해 주세요.';$('retry').hidden=false;
    }
  }
  $('retry').addEventListener('click',load);
  $('metric').addEventListener('change',()=>{state.metric=$('metric').value;updateMap();});
  $('tab-area').addEventListener('click',()=>setMode('area'));
  $('tab-p2').addEventListener('click',()=>setMode('p2'));
  for(const m of ['area','p2'])$('tab-'+m).addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const next=m==='area'?'p2':'area';setMode(next);$('tab-'+next).focus();}});
  $('reset-view').addEventListener('click',()=>map.fitBounds(allBounds,{padding:[16,16],animate:false}));
  $('two-point').addEventListener('click',twoPoint);
  $('workspace').addEventListener('click',e=>{const a=e.target.closest('button[data-area]'),p=e.target.closest('button[data-candidate]');if(a)selectArea(a.dataset.area,true);if(p){candidateDetail(p.dataset.candidate,true);const point=data.ps.candidates.find(x=>x.id===p.dataset.candidate);map.setView([point.lat,point.lon],11,{animate:false});}});
  load();
})();
