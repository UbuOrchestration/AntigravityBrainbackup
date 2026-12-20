import fetch from 'node-fetch'; // or global fetch in Node 18+

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function testProperty(propertyId, address) {
  console.log(`\n--- ${address} (${propertyId}) ---`);
  try {
    const url = `https://www.redfin.com/stingray/api/home/details/belowTheFold?propertyId=${propertyId}&accessLevel=1`;
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://www.redfin.com/' } });
    const txt = await res.text();
    if (txt.startsWith('{}&&')) {
      const data = JSON.parse(txt.slice(4));
      // Look through sections and amenities or dataSourceAttributes
      const info = data.payload?.publicRecordsInfo || {};
      const agent = data.payload?.agentInfo || {};
      console.log('agentInfo:', JSON.stringify(agent));
      if (data.payload?.amenitiesInfo) {
        console.log('amenitiesInfo found');
      }
      // Search for agent strings
      const raw = JSON.stringify(data.payload);
      const matches = raw.match(/"([^"]*(?:agent|broker|phone|contact)[^"]*)":"?([^",}]+)"?/gi);
      if (matches) {
        console.log('Matches:', matches.slice(0, 20));
      }
    } else {
      console.log('Response not json:', txt.slice(0, 200));
    }
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function run() {
  await testProperty('182625641', '2857 Clever Ln');
  await testProperty('46390175', '4485 Weeping Willow Cir');
  await testProperty('46401677', '135 Heron Bay Cir');
}

run();
