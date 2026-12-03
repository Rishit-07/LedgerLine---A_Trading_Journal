import tableUrl from './locations/iso3166.json?url';

// The same-origin asset is fetched only when the Create view opens; no location selection leaves the picker.
const collator=new Intl.Collator('en',{sensitivity:'base'});
const byName=(a,b)=>collator.compare(a[1],b[1])||a[0].localeCompare(b[0]);
let locationTable;

function fetchTable(){
  locationTable??=fetch(tableUrl,{credentials:'same-origin'}).then(response=>{
    if(!response.ok)throw Error('Could not load club locations.');
    return response.json();
  }).then(entries=>new Map(entries.map(([code,name,regions])=>[code,{name,regions:[...regions].sort(byName)}]))).catch(error=>{
    locationTable=undefined;
    throw error;
  });
  return locationTable;
}

export function clubLocationPicker(form){
  const country=form.querySelector('[data-club-country]');
  const region=form.querySelector('[data-club-region]');
  const note=form.querySelector('[data-club-location-note]');
  const retry=form.querySelector('[data-club-location-retry]');
  let entries,loading=false;

  function syncRegion(){
    const area=entries?.get(country.value);
    region.replaceChildren(new Option(area?'Country-wide':'Select a country or territory',''));
    region.disabled=!area?.regions.length;
    if(area){
      region.append(...area.regions.map(([code,name])=>new Option(name,code)));
      note.textContent=area.regions.length?'Choose a region, or leave this club country-wide.':'No first-level regions are listed. This club will be country-wide.';
    }else note.textContent='Global clubs have no listed location. This is a label for discovery and does not restrict who can join.';
  }
  async function ensure(){
    if(entries||loading)return;
    loading=true;retry.hidden=true;
    country.disabled=true;
    note.textContent='Loading countries and regions…';
    try{
      entries=await fetchTable();
      const options=[...entries].map(([code,{name}])=>[code,name]).sort(byName);
      country.replaceChildren(new Option('Global',''),...options.map(([code,name])=>new Option(name,code)));
      country.disabled=false;syncRegion();
    }catch{
      note.textContent='Countries could not load. Retry or continue with a global club.';
      retry.hidden=false;
    }finally{loading=false;}
  }
  country.addEventListener('change',syncRegion);
  retry.addEventListener('click',ensure);
  form.addEventListener('reset',()=>queueMicrotask(()=>{
    country.value='';
    if(entries)syncRegion();
  }));

  return {
    ensure,
    value(){
      const area=entries?.get(country.value);
      if(!area)return '';
      const selected=area.regions.find(([code])=>code===region.value);
      if(!selected)return area.name;
      return collator.compare(selected[1],area.name)===0?area.name:selected[1]+', '+area.name;
    },
  };
}
