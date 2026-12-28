/**
 * Wanderwall: the cities whose stickers are painted before anybody visits.
 *
 *   node scripts/wanderwall-stickers.mjs            prints the insert (run it on the live database)
 *   node scripts/wanderwall-stickers.mjs --prompts  prints one picture prompt per city, to paint elsewhere
 *
 * A row lands as `queued`, and the map-stickers cron job (migration 071) has
 * find-place paint two of them every two minutes. A city already in the table
 * is left alone, so this can be run again after adding a line. Any other city
 * gets its sticker by itself the first time somebody pins a photo there.
 *
 * CITIES: country code | name as in public/wanderwall/places.json | what to
 * show. For a town that list does not have, add `| lat, lng`.
 */
import { readFileSync } from 'node:fs';

const CITIES = `
GB|London|Big Ben and the Houses of Parliament, Tower Bridge and a red double-decker bus, with plane trees by the Thames
GB|Edinburgh|Edinburgh Castle on its rock, the Scott Monument and old stone townhouses, with heather
IE|Dublin|the Ha'penny Bridge over the Liffey, a Georgian door and Dublin Castle, with green lawns
FR|Paris|the Eiffel Tower, the Arc de Triomphe and the dome of Sacre-Coeur, with plane trees and a bridge over the Seine at the base
FR|Nice|the curved Promenade des Anglais, the pink domed Hotel Negresco and the blue bay, with palms
MC|Monaco|the harbour with yachts, the Monte Carlo Casino and the Prince's Palace on its rock
ES|Barcelona|the Sagrada Familia, a mosaic lizard and houses from Park Guell, with palms and the sea
ES|Madrid|the Royal Palace, the Metropolis Building and the bear and strawberry tree statue
ES|Sevilla|the Giralda tower, the tiled bridges of Plaza de Espana and orange trees
ES|Ibiza|the walled old town of Dalt Vila above a turquoise cove, with pines|38.9067, 1.4206
PT|Lisbon|a yellow tram on a steep street, Belem Tower and tiled houses
PT|Porto|the Dom Luis bridge over the Douro, colourful riverside houses and a wooden rabelo boat
IT|Rome|the Colosseum, the Trevi Fountain and the dome of St Peter's, with umbrella pines
IT|Venice|the Rialto Bridge, a gondola on the canal and the bell tower of San Marco
IT|Florence|the red dome of the Cathedral, the Ponte Vecchio and cypress trees
IT|Milan|Milan Cathedral with its marble spires and the glass Galleria
IT|Naples|the bay with Mount Vesuvius, Castel dell'Ovo and lemon trees
GR|Athens|the Parthenon on the Acropolis, with olive trees and white houses below
GR|Mykonos|the white windmills, blue shutters and bougainvillea beside the sea|37.4467, 25.3289
GR|Santorini|white houses and blue domes of Oia on the cliff above the caldera, with bougainvillea|36.4166, 25.4324
MT|Valletta|the golden stone bastions, the dome of the Carmelite church and a painted luzzu boat
HR|Dubrovnik|the walled old town with terracotta roofs and Fort Lovrijenac above the Adriatic
NL|Amsterdam|gabled canal houses, a small bridge with bicycles, and tulips
BE|Brussels|the Atomium and the golden guildhalls of the Grand-Place
DE|Berlin|the Brandenburg Gate, the TV Tower and linden trees
DE|Munich|the twin towers of the Frauenkirche, the New Town Hall and the Alps behind
AT|Vienna|Schonbrunn Palace, the roof of St Stephen's Cathedral and the giant Ferris wheel
AT|Salzburg|Hohensalzburg Fortress above baroque domes, with the Alps
CH|Zürich|the twin towers of the Grossmunster by the lake, with snowy Alps
CH|Geneva|the tall water jet on the lake, a flower clock and Mont Blanc
CZ|Prague|Charles Bridge, Prague Castle and the towers of the old town
HU|Budapest|the Parliament on the Danube, the Chain Bridge and Fisherman's Bastion
PL|Kraków|Wawel Castle, St Mary's Basilica and a flower stall
DK|Copenhagen|the coloured houses and boats of Nyhavn and the Little Mermaid on her rock
SE|Stockholm|the coloured gables of Gamla Stan, the City Hall tower and a ferry on the water
NO|Oslo|the white marble Opera House by the fjord, a stave church and pines
NO|Tromsø|the Arctic Cathedral, snowy peaks and green northern lights
FI|Helsinki|the white Helsinki Cathedral, a harbour ferry and birch trees
IS|Reykjavík|Hallgrimskirkja church, coloured iron roofs, a geyser and northern lights
TR|İstanbul|Hagia Sophia, the Galata Tower and a ferry on the Bosphorus, with tulips
TR|Nevşehir|the fairy chimneys of Cappadocia with hot air balloons above
TR|Antalya|Hadrian's Gate, the old harbour and turquoise sea below cliffs
AE|Dubai|the Burj Khalifa, the sail-shaped Burj Al Arab and a palm oasis with dunes
AE|Abu Dhabi|the white domes of Sheikh Zayed Grand Mosque, mangroves and calm water
QA|Doha|the Museum of Islamic Art, the skyline of West Bay and a wooden dhow
SA|Riyadh|the Kingdom Centre tower, the mud-brick walls of Diriyah and date palms
OM|Muscat|the Sultan Qaboos Grand Mosque, rocky mountains and a wooden dhow
JO|Petra|the carved rose-red Treasury between canyon walls, with a camel|30.3285, 35.4444
IL|Jerusalem|the golden stone walls of the old city, the Tower of David and olive trees
EG|Cairo|the Pyramids of Giza, the Sphinx and date palms with a felucca on the Nile
EG|Luxor|the columns of Karnak, an obelisk and a felucca on the Nile
MA|Marrakesh|the Koutoubia minaret, a tiled archway, palms and the Atlas mountains
NG|Lagos|the Lekki-Ikoyi Link Bridge, a yellow danfo bus and the Civic Centre by the lagoon, with palms
NG|Abuja|Zuma Rock, the National Mosque's golden dome and the city gate
GH|Accra|the Black Star Gate, a painted fishing boat and palms
KE|Nairobi|acacia trees and a giraffe in front of the city skyline and its round KICC tower
TZ|Zanzibar|the carved doors and Old Fort of Stone Town, a dhow and palms
TZ|Arusha|Mount Kilimanjaro behind acacia trees, with an elephant
ZA|Cape Town|Table Mountain, the coloured houses of Bo-Kaap and penguins on a beach
ZW|Victoria Falls|the great curtain of falling water with a rainbow and the steel arch bridge|-17.9318, 25.8307
MU|Port Louis|the mountain of Le Morne above a turquoise lagoon, with palms
SC|Victoria|granite boulders and leaning palms on a white beach, with a giant tortoise
US|New York City|the Statue of Liberty, the Empire State Building, the Brooklyn Bridge and a yellow taxi
US|Los Angeles|the Griffith Observatory, palm trees and the Santa Monica Pier Ferris wheel
US|San Francisco|the Golden Gate Bridge, a cable car and the painted Victorian houses
US|Las Vegas|a sparkling fountain, a small Eiffel Tower and pyramid of the Strip, with desert cactus
US|Miami|pastel Art Deco hotels of Ocean Drive, a lifeguard hut and palms
US|Orlando|orange trees, a fountain on Lake Eola with its swan boats and a roller coaster
US|Chicago|the mirrored Cloud Gate, the Willis Tower and a bridge over the river
US|Washington|the Capitol, the Washington Monument and cherry blossom
US|Boston|the Old State House, a swan boat and brick rowhouses with autumn trees
US|New Orleans|iron-lace balconies of the French Quarter, a streetcar, a trumpet and St Louis Cathedral
US|Nashville|a guitar, the Parthenon of Nashville and the pedestrian bridge
US|Seattle|the Space Needle, Mount Rainier and evergreen trees
US|Honolulu|Diamond Head above Waikiki, a surfboard, hibiscus and palms
US|Grand Canyon Village|the layered red cliffs of the Grand Canyon with the Colorado River below|36.0544, -112.1401
CA|Toronto|the CN Tower, the Rogers Centre dome and maple trees by the lake
CA|Vancouver|Canada Place sails, the Lions Gate Bridge, a totem pole and snowy mountains
CA|Montréal|Notre-Dame Basilica, the Biosphere dome and autumn maples
CA|Banff|turquoise Moraine Lake below jagged peaks with a red canoe|51.1784, -115.5708
CA|Niagara Falls|the Horseshoe Falls with mist, a rainbow and a small boat
MX|Mexico City|the Angel of Independence, the Palace of Fine Arts and marigolds
MX|Cancún|the pyramid of Kukulcan at Chichen Itza, a white beach and palms
MX|Tulum|the clifftop Mayan temple over turquoise sea, with palms|20.2114, -87.4654
MX|Cabo San Lucas|the sea arch of Land's End, a whale tail and cactus
CU|Havana|the Capitolio, a pastel vintage car and palms on the Malecon
JM|Montego Bay|a turquoise bay with a wooden pier, a waterfall, hibiscus and palms
JM|Kingston|Devon House, the Blue Mountains and mango trees
BS|Nassau|a pastel colonial house, a pink flamingo, palms and clear turquoise water
BB|Bridgetown|the Parliament Buildings clock tower, a fishing boat and palms on a white beach
DO|Punta Cana|leaning palms on a white beach, a thatched hut and a catamaran
PR|San Juan|the sentry box of El Morro fort and the coloured houses of old San Juan
AW|Oranjestad|a wind-bent divi-divi tree on a white beach and a pastel Dutch gable
PA|Panama City|a ship in the locks of the Panama Canal, the old town bell tower and palms
CR|San José|Arenal volcano, a toucan and rainforest with a waterfall
CO|Cartagena|flowered balconies of the walled city, the yellow clock tower and palms
PE|Cusco|the terraces of Machu Picchu below Huayna Picchu with a llama
PE|Lima|the Miraflores sea cliffs, the Cathedral and a paraglider wing without a rider
BR|Rio de Janeiro|Christ the Redeemer on Corcovado, Sugarloaf Mountain with its cable car and palms
AR|Buenos Aires|the Obelisk, the coloured houses of Caminito and jacaranda trees
EC|Puerto Ayora|a giant tortoise, a blue-footed booby and lava rocks by clear sea|-0.7393, -90.3138
IN|New Delhi|India Gate, the Lotus Temple and an auto rickshaw with marigolds
IN|Mumbai|the Gateway of India, the Taj Mahal Palace hotel and a wooden boat
IN|Agra|the Taj Mahal with its reflecting pool and cypress trees
IN|Jaipur|the pink Hawa Mahal, Amber Fort and a peacock
IN|Kochi|Chinese fishing nets, a houseboat and coconut palms
LK|Colombo|the Lotus Tower, a tuk-tuk, a Buddhist stupa and palms
NP|Kathmandu|Boudhanath stupa with bright prayer bunting and the snowy Himalaya
MV|Male|overwater villas on a turquoise lagoon with palms and a manta ray
CN|Beijing|the Temple of Heaven and the Great Wall winding over hills
CN|Shanghai|the Oriental Pearl Tower, Shanghai Tower and the pavilion of Yu Garden
CN|Guilin|karst peaks above the Li River with a bamboo raft
MO|Macau|the ruins of St Paul's, a pastel square and the A-Ma Temple
TW|Taipei|Taipei 101, a red-roofed temple and green hills
JP|Tokyo|Tokyo Tower, the great red lantern of Senso-ji without writing, and cherry blossom
JP|Kyoto|the red torii path of Fushimi Inari, the Golden Pavilion and maples
JP|Osaka|Osaka Castle, a takoyaki stall and cherry blossom
JP|Fujikawaguchiko|Mount Fuji above its lake with a red pagoda and cherry blossom|35.5171, 138.7518
KR|Seoul|Gyeongbokgung Palace, N Seoul Tower and cherry blossom
KR|Busan|the coloured houses of Gamcheon, a seaside temple and Gwangan Bridge
MY|Kuala Lumpur|the Petronas Towers, the golden steps of Batu Caves and palms
MY|George Town|a pastel shophouse, Kek Lok Si pagoda and a trishaw
MY|Melaka|the red Dutch square church, a flowered trishaw and the river|2.196, 102.2405
MY|Langkawi|the curved Sky Bridge, a sea eagle and green islands|6.35, 99.8
MY|Kota Kinabalu|Mount Kinabalu, the floating mosque and an orangutan
TH|Phuket|the limestone pillar of Phang Nga Bay, a longtail boat and a pastel Sino-Portuguese house
TH|Chiang Mai|the golden stupa of Doi Suthep, paper lanterns and misty hills
TH|Krabi|limestone cliffs of Railay beach with a longtail boat and palms
TH|Pattaya|the carved wooden Sanctuary of Truth by the sea with palms
TH|Ko Pha-ngan|palm beaches, a jungle hill and a full moon over the sea|9.7386, 100.0136
TH|Ko Tao|the twin beaches of Koh Nang Yuan joined by a sandbar, with a sea turtle|10.0956, 99.8404
VN|Hanoi|the Turtle Tower on Hoan Kiem Lake, the One Pillar Pagoda and lotus flowers
VN|Hội An|the Japanese Covered Bridge, silk lanterns and yellow houses by the river|15.8801, 108.338
VN|Huế|the Imperial City gate, a royal pagoda and lotus ponds
VN|Nha Trang|the Po Nagar Cham towers, a white beach and palms
KH|Siem Reap|the towers of Angkor Wat over a lotus pond, with sugar palms
LA|Luang Prabang|Wat Xieng Thong, Kuang Si waterfall and a slow boat on the Mekong
ID|Jakarta|the National Monument, old Batavia houses and a wooden pinisi boat
ID|Denpasar|the Ulun Danu temple on its lake, a carved split gate and frangipani
ID|Ubud|terraced rice fields, a carved stone gate and a monkey|-8.5069, 115.2625
ID|Yogyakarta|the stone stupas of Borobudur with Mount Merapi behind
PH|Manila|Fort Santiago's gate, a bright jeepney without writing and palms
PH|El Nido|limestone cliffs over a turquoise lagoon with an outrigger boat|11.1956, 119.4075
AU|Sydney|the Opera House, the Harbour Bridge and a ferry with eucalyptus
AU|Melbourne|Flinders Street Station, a green tram and the bright beach huts of Brighton
AU|Cairns|the coral of the Great Barrier Reef, a sea turtle and rainforest
NZ|Auckland|the Sky Tower, sailing boats and green volcanic hills
NZ|Queenstown|the Remarkables above Lake Wakatipu, a steamship and a gondola lift|-45.0302, 168.6627
FJ|Nadi|a thatched bure on a white beach with palms and coral|-17.7765, 177.4356
PF|Papeete|the peak of Bora Bora above a turquoise lagoon with overwater huts
`;

const rows = CITIES.trim().split('\n').map((l) => l.split('|').map((s) => s.trim()));
const places = JSON.parse(readFileSync(new URL('../public/wanderwall/places.json', import.meta.url), 'utf8'));

// the painter's own rules for a town's key, name and prompt (Node strips the types)
const { stickerKey, stickerPrompt } = await import('../supabase/functions/find-place/stickers.ts');
const { fold } = await import('../supabase/functions/find-place/place.ts');
const country = new Intl.DisplayNames(['en'], { type: 'region' });

const unknown = [];
const out = rows.map(([cc, city, subject, at]) => {
  let pos = at ? at.split(',').map(Number) : null;
  if (pos === null) {
    const town = places.filter((p) => p[2] === cc && fold(p[0]) === fold(city)).sort((a, b) => b[5] - a[5])[0];
    if (town) pos = [town[3], town[4]];
    else unknown.push(`${cc} ${city}`);
  }
  return { key: stickerKey(cc, city), city, country: country.of(cc), cc, lat: pos?.[0], lng: pos?.[1], subject };
});
const twice = out.filter((r, i) => out.findIndex((o) => o.key === r.key) !== i).map((r) => r.key);
if (unknown.length > 0 || twice.length > 0) {
  console.error('Not in places.json (fix the name or add | lat, lng):', unknown, 'Listed twice:', twice);
  process.exit(1);
}

if (process.argv.includes('--prompts')) {
  for (const r of out) console.log(JSON.stringify({ key: r.key, prompt: stickerPrompt(r) }));
} else {
  const q = (s) => `'${s.replace(/'/g, "''")}'`;
  console.log('insert into public.map_stickers (key, city, country, cc, lat, lng, subject, source) values');
  console.log(out.map((r) => `  (${[q(r.key), q(r.city), q(r.country), q(r.cc), r.lat, r.lng, q(r.subject), q('world')].join(', ')})`).join(',\n'));
  console.log('on conflict (key) do nothing;');
}
console.error(`${out.length} cities`);
