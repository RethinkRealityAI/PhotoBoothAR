/**
 * Wanderwall's curated landmarks: the place picker's list, and the targets a
 * phone's GPS position snaps to. Ordered by priority (Johor first, then the
 * rest of Malaysia, Singapore, Vietnam, Thailand and further afield).
 *
 * Coordinates sit on the landmark itself and were checked against Wikipedia
 * (or, where it gives none, OpenStreetMap-derived listings) in December 2026.
 * `model` names a CATALOG id in ./globe/landmarks.js when a 3D model exists.
 */

export interface Landmark {
  /** kebab-case, unique */
  id: string;
  /** display name, e.g. "Petronas Twin Towers" */
  name: string;
  city: string;
  /** state or province; '' if none */
  region: string;
  country: string;
  /** ISO 3166-1 alpha-2, upper case */
  cc: string;
  lat: number;
  lng: number;
  /** one emoji for the picker tile */
  emoji: string;
  /** one short, fun, factual sentence */
  blurb: string;
  /** CATALOG id in globe/landmarks.js, when a 3D model exists */
  model?: string;
}

export const LANDMARKS: Landmark[] = [
  /* ── Johor ── */
  { id: 'sultan-abu-bakar-mosque', name: 'Sultan Abu Bakar State Mosque', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.45696, lng: 103.75105, emoji: '🕌', blurb: 'Its four minarets were modelled on Victorian clock towers, high above the Straits.', model: 'sultan-abu-bakar' },
  { id: 'legoland-malaysia', name: 'Legoland Malaysia', city: 'Iskandar Puteri', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.425, lng: 103.62722, emoji: '🧱', blurb: "Asia's first Legoland, opened in 2012, built from millions of plastic bricks.", model: 'legoland-malaysia' },
  { id: 'sultan-ibrahim-building', name: 'Bangunan Sultan Ibrahim', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.45789, lng: 103.76106, emoji: '🏛️', blurb: 'The old state secretariat on Bukit Timbalan, finished in 1940.' },
  { id: 'jb-old-chinese-temple', name: 'Johor Bahru Old Chinese Temple', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.46056, lng: 103.76306, emoji: '🏮', blurb: 'Five deities share this 19th-century temple, home of the Chingay parade.' },
  { id: 'glass-temple', name: 'Arulmigu Sri Rajakaliamman Glass Temple', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.46861, lng: 103.75972, emoji: '🪞', blurb: 'Hundreds of thousands of glass pieces make this Hindu temple sparkle.' },
  { id: 'johor-causeway', name: 'Johor–Singapore Causeway', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.45278, lng: 103.76917, emoji: '🌉', blurb: 'Opened in 1924, it carries road and rail between Malaysia and Singapore.' },
  { id: 'danga-bay', name: 'Danga Bay', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.475, lng: 103.724, emoji: '🌅', blurb: 'A waterfront strip on the Straits of Johor, made for sunset strolls.' },
  { id: 'mid-valley-southkey', name: 'Mid Valley Southkey', city: 'Johor Bahru', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.50125, lng: 103.77736, emoji: '🛍️', blurb: "One of Johor's biggest malls, a favourite weekend run from Singapore." },
  { id: 'puteri-harbour', name: 'Puteri Harbour', city: 'Iskandar Puteri', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.41716, lng: 103.65833, emoji: '⛵', blurb: 'A marina town of yachts, waterfront cafes and a Hello Kitty theme park.' },
  { id: 'johor-premium-outlets', name: 'Johor Premium Outlets', city: 'Kulai', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.60379, lng: 103.6205, emoji: '🏷️', blurb: "Southeast Asia's first premium outlet mall, opened in 2011." },
  { id: 'gunung-pulai', name: 'Gunung Pulai', city: 'Kulai', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.60278, lng: 103.54583, emoji: '⛰️', blurb: 'A rainforest peak with waterfalls, a classic Johor hike.' },
  { id: 'kota-tinggi-waterfalls', name: 'Kota Tinggi Waterfalls', city: 'Kota Tinggi', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.83047, lng: 103.83229, emoji: '💦', blurb: 'Cool pools tumbling off Gunung Muntahak, a weekend dip since forever.' },
  { id: 'desaru-coast', name: 'Desaru Coast', city: 'Kota Tinggi', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.54156, lng: 104.2685, emoji: '🏖️', blurb: 'Long sandy beaches facing the South China Sea, plus a big water park.' },
  { id: 'pulau-rawa', name: 'Pulau Rawa', city: 'Mersing', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 2.52028, lng: 103.97583, emoji: '🏝️', blurb: 'A tiny island off Mersing with powder-white sand and clear water.' },
  { id: 'kukup', name: 'Kukup Fishing Village', city: 'Pontian', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.32639, lng: 103.44472, emoji: '🦐', blurb: 'A village on stilts over the water, famous for its seafood.' },
  { id: 'tanjung-piai', name: 'Tanjung Piai', city: 'Pontian', region: 'Johor', country: 'Malaysia', cc: 'MY', lat: 1.26611, lng: 103.51083, emoji: '🧭', blurb: 'The southernmost tip of mainland Asia, wrapped in mangroves.' },

  /* ── rest of Malaysia ── */
  { id: 'petronas-twin-towers', name: 'Petronas Twin Towers', city: 'Kuala Lumpur', region: 'Federal Territory of Kuala Lumpur', country: 'Malaysia', cc: 'MY', lat: 3.15778, lng: 101.71167, emoji: '🏙️', blurb: 'The tallest twin towers on Earth, joined by a skybridge on floors 41 and 42.', model: 'petronas' },
  { id: 'merdeka-118', name: 'Merdeka 118', city: 'Kuala Lumpur', region: 'Federal Territory of Kuala Lumpur', country: 'Malaysia', cc: 'MY', lat: 3.14167, lng: 101.70083, emoji: '🗼', blurb: "The world's second-tallest building, its glass faceted like songket cloth.", model: 'merdeka-118' },
  { id: 'kl-tower', name: 'KL Tower', city: 'Kuala Lumpur', region: 'Federal Territory of Kuala Lumpur', country: 'Malaysia', cc: 'MY', lat: 3.15265, lng: 101.70358, emoji: '📡', blurb: 'A telecom tower on a forested hill, with a sky box over the city.' },
  { id: 'batu-caves', name: 'Batu Caves', city: 'Batu Caves', region: 'Selangor', country: 'Malaysia', cc: 'MY', lat: 3.2374, lng: 101.6839, emoji: '🌈', blurb: 'A 43 m golden Lord Murugan guards 272 rainbow steps up to the cave.', model: 'batu-caves' },
  { id: 'putra-mosque', name: 'Putra Mosque', city: 'Putrajaya', region: 'Federal Territory of Putrajaya', country: 'Malaysia', cc: 'MY', lat: 2.93607, lng: 101.68905, emoji: '🕌', blurb: 'The pink-domed mosque on the lake, built with rose-tinted granite.' },
  { id: 'christ-church-melaka', name: 'Christ Church & Stadthuys', city: 'Melaka', region: 'Melaka', country: 'Malaysia', cc: 'MY', lat: 2.19433, lng: 102.24939, emoji: '⛪', blurb: 'Bright red Dutch buildings from the 1700s on Melaka\'s old town square.' },
  { id: 'kek-lok-si', name: 'Kek Lok Si Temple', city: 'George Town', region: 'Penang', country: 'Malaysia', cc: 'MY', lat: 5.39953, lng: 100.27373, emoji: '🛕', blurb: 'Its pagoda is Chinese at the base, Thai in the middle and Burmese on top.', model: 'kek-lok-si' },
  { id: 'george-town-street-art', name: 'George Town Street Art', city: 'George Town', region: 'Penang', country: 'Malaysia', cc: 'MY', lat: 5.41468, lng: 100.33823, emoji: '🚲', blurb: 'Home of "Children on a Bicycle", the mural everyone queues to pose with.' },
  { id: 'langkawi-sky-bridge', name: 'Langkawi Sky Bridge', city: 'Langkawi', region: 'Kedah', country: 'Malaysia', cc: 'MY', lat: 6.38639, lng: 99.6625, emoji: '🚡', blurb: 'A curved walkway hung 660 m up Gunung Mat Cincang, reached by cable car.' },
  { id: 'mount-kinabalu', name: 'Mount Kinabalu', city: 'Kundasang', region: 'Sabah', country: 'Malaysia', cc: 'MY', lat: 6.075, lng: 116.55861, emoji: '🏔️', blurb: 'At 4,095 m, the highest peak in Malaysia, climbed for sunrise.' },

  /* ── Singapore ── */
  { id: 'marina-bay-sands', name: 'Marina Bay Sands', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.2825, lng: 103.86, emoji: '🏨', blurb: 'Three towers topped by a 340 m SkyPark with an infinity pool.', model: 'marina-bay-sands' },
  { id: 'merlion', name: 'Merlion', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.28683, lng: 103.85453, emoji: '🦁', blurb: 'Half lion, half fish, spouting water into Marina Bay since 1972.', model: 'merlion' },
  { id: 'supertree-grove', name: 'Supertree Grove', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.28192, lng: 103.86395, emoji: '🌳', blurb: 'Vertical gardens up to 50 m tall that light up every night.', model: 'supertree-grove' },
  { id: 'jewel-rain-vortex', name: 'Jewel Changi Rain Vortex', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.36444, lng: 103.99139, emoji: '🌧️', blurb: "The world's tallest indoor waterfall, pouring through a glass dome." },
  { id: 'singapore-flyer', name: 'Singapore Flyer', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.2894, lng: 103.86323, emoji: '🎡', blurb: 'A 165 m observation wheel with views across three countries.' },
  { id: 'universal-studios-singapore', name: 'Universal Studios Singapore', city: 'Singapore', region: 'Sentosa', country: 'Singapore', cc: 'SG', lat: 1.25389, lng: 103.82389, emoji: '🌐', blurb: 'The theme park on Sentosa, guarded by its famous spinning globe.' },
  { id: 'esplanade', name: 'Esplanade', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.28972, lng: 103.85528, emoji: '🎭', blurb: 'Locals call the spiky theatre domes "the durians".' },

  /* ── Vietnam ── */
  { id: 'golden-bridge', name: 'Golden Bridge', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 15.99472, lng: 107.99639, emoji: '🤲', blurb: 'A gold walkway held up by two giant stone hands in the Ba Na Hills.', model: 'golden-bridge' },
  { id: 'dragon-bridge', name: 'Dragon Bridge', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 16.06111, lng: 108.22667, emoji: '🐉', blurb: 'On weekend nights its dragon breathes real fire and water.' },
  { id: 'japanese-covered-bridge', name: 'Japanese Covered Bridge', city: 'Hoi An', region: 'Quang Nam', country: 'Vietnam', cc: 'VN', lat: 15.87694, lng: 108.32611, emoji: '🏮', blurb: 'A 1590s wooden bridge with a tiny temple, glowing under lanterns.', model: 'covered-bridge' },
  { id: 'ha-long-bay', name: 'Ha Long Bay', city: 'Ha Long', region: 'Quang Ninh', country: 'Vietnam', cc: 'VN', lat: 20.9, lng: 107.2, emoji: '⛵', blurb: 'Nearly 2,000 limestone islands rising from emerald water.', model: 'ha-long-bay' },
  { id: 'turtle-tower', name: 'Turtle Tower, Hoan Kiem Lake', city: 'Hanoi', region: '', country: 'Vietnam', cc: 'VN', lat: 21.02778, lng: 105.85222, emoji: '🐢', blurb: 'A little tower on an islet in the lake of the returned sword.', model: 'turtle-tower' },
  { id: 'landmark-81', name: 'Landmark 81', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.795, lng: 106.72194, emoji: '🎋', blurb: "Vietnam's tallest building, shaped like a bundle of bamboo.", model: 'landmark-81' },
  { id: 'ben-thanh-market', name: 'Ben Thanh Market', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.77252, lng: 106.69802, emoji: '🛒', blurb: 'Saigon\'s bustling market under its famous clock tower.' },

  /* ── Thailand ── */
  { id: 'wat-arun', name: 'Wat Arun', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.74361, lng: 100.48889, emoji: '🛕', blurb: 'The Temple of Dawn, its spire studded with broken Chinese porcelain.', model: 'wat-arun' },
  { id: 'grand-palace', name: 'Grand Palace', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.75, lng: 100.49194, emoji: '👑', blurb: 'Home of the Emerald Buddha and the kings of Siam since 1782.' },
  { id: 'king-power-mahanakhon', name: 'King Power MahaNakhon', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.72361, lng: 100.52833, emoji: '🧊', blurb: 'The "pixelated" tower with a glass-floored skywalk 314 m up.' },
  { id: 'big-buddha-phuket', name: 'Big Buddha Phuket', city: 'Phuket', region: '', country: 'Thailand', cc: 'TH', lat: 7.8276, lng: 98.31285, emoji: '🙏', blurb: 'A 45 m white marble Buddha sitting on top of Nakkerd Hill.', model: 'big-buddha' },
  { id: 'maya-bay', name: 'Maya Bay', city: 'Krabi', region: 'Phi Phi Islands', country: 'Thailand', cc: 'TH', lat: 7.67889, lng: 98.765, emoji: '🏝️', blurb: 'The cliff-ringed cove from "The Beach", now protected for its sharks.' },
  { id: 'white-temple', name: 'White Temple (Wat Rong Khun)', city: 'Chiang Rai', region: '', country: 'Thailand', cc: 'TH', lat: 19.82467, lng: 99.76333, emoji: '🤍', blurb: 'An all-white temple glittering with mirror mosaic, still being built.', model: 'white-temple' },
  { id: 'doi-suthep', name: 'Wat Phra That Doi Suthep', city: 'Chiang Mai', region: '', country: 'Thailand', cc: 'TH', lat: 18.805, lng: 98.92167, emoji: '🐍', blurb: 'A golden chedi reached by 306 steps lined with naga serpents.' },

  /* ── further afield ── */
  { id: 'angkor-wat', name: 'Angkor Wat', city: 'Siem Reap', region: '', country: 'Cambodia', cc: 'KH', lat: 13.4125, lng: 103.86667, emoji: '🌄', blurb: 'The largest religious monument on Earth, five lotus towers over a moat.', model: 'angkor-wat' },
  { id: 'borobudur', name: 'Borobudur', city: 'Magelang', region: 'Central Java', country: 'Indonesia', cc: 'ID', lat: -7.60806, lng: 110.20389, emoji: '🛕', blurb: 'A 9th-century Buddhist temple with 504 Buddha statues.' },
  { id: 'lempuyang-gates', name: 'Gates of Heaven, Lempuyang', city: 'Karangasem', region: 'Bali', country: 'Indonesia', cc: 'ID', lat: -8.39146, lng: 115.63131, emoji: '⛩️', blurb: 'A split gate framing Mount Agung, the most queued-for photo in Bali.' },
  { id: 'kuang-si-falls', name: 'Kuang Si Falls', city: 'Luang Prabang', region: '', country: 'Laos', cc: 'LA', lat: 19.74917, lng: 101.99167, emoji: '🩵', blurb: 'Turquoise pools stepping down a jungle hillside.' },
  { id: 'shwedagon-pagoda', name: 'Shwedagon Pagoda', city: 'Yangon', region: '', country: 'Myanmar', cc: 'MM', lat: 16.79833, lng: 96.14972, emoji: '✨', blurb: 'A gilded stupa crowned with thousands of diamonds and rubies.' },
  { id: 'chocolate-hills', name: 'Chocolate Hills', city: 'Carmen', region: 'Bohol', country: 'Philippines', cc: 'PH', lat: 9.7988, lng: 124.1674, emoji: '🍫', blurb: 'Over 1,200 grassy domes that turn chocolate brown in the dry season.' },
  // ── Holiday voyage ports (Singapore, Ko Samui, Laem Chabang, Phu My, Chan May,
  //    Ha Long, Hong Kong). Coordinates from general knowledge, to about
  //    a few hundred metres: good enough to snap a phone to, not surveyed.
  { id: 'marina-bay-cruise-centre', name: 'Marina Bay Cruise Centre', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.2664, lng: 103.8609, emoji: '🚢', blurb: 'Where the big ships sail from, with the skyline as a send-off.' },
  { id: 'wat-phra-yai', name: 'Big Buddha Temple (Wat Phra Yai)', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5708, lng: 100.0603, emoji: '🪷', blurb: 'A 12 metre golden Buddha watching over Samui since 1972.' },
  { id: 'fishermans-village', name: 'Fisherman\'s Village, Bophut', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5578, lng: 100.0297, emoji: '🎣', blurb: 'Old wooden shophouses turned into a seaside walking street.' },
  { id: 'chaweng-beach', name: 'Chaweng Beach', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5318, lng: 100.0614, emoji: '🏖️', blurb: 'Seven kilometres of powder sand, Samui\'s busiest stretch.' },
  { id: 'na-muang-waterfall', name: 'Na Muang Waterfall', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.4672, lng: 99.9881, emoji: '💦', blurb: 'Purple rock falls named for the colour of their stone.' },
  { id: 'ang-thong', name: 'Ang Thong Marine Park', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.6228, lng: 99.6747, emoji: '🏝️', blurb: '42 jungle islands and an emerald lagoon inside one of them.' },
  { id: 'laem-chabang-port', name: 'Laem Chabang Port', city: 'Laem Chabang', region: 'Chonburi', country: 'Thailand', cc: 'TH', lat: 13.0827, lng: 100.883, emoji: '⚓', blurb: 'Thailand\'s biggest port and the cruise gateway to Bangkok.' },
  { id: 'sanctuary-of-truth', name: 'Sanctuary of Truth', city: 'Pattaya', region: 'Chonburi', country: 'Thailand', cc: 'TH', lat: 12.9728, lng: 100.8892, emoji: '🛕', blurb: 'A 105 metre temple carved entirely from wood, still being built.' },
  { id: 'wat-pho', name: 'Wat Pho', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.7465, lng: 100.493, emoji: '😌', blurb: 'Home of the 46 metre Reclining Buddha and Thai massage.' },
  { id: 'phu-my-port', name: 'Phu My Port', city: 'Phu My', region: 'Ba Ria-Vung Tau', country: 'Vietnam', cc: 'VN', lat: 10.583, lng: 107.033, emoji: '⚓', blurb: 'The deep-water cruise stop for Ho Chi Minh City.' },
  { id: 'notre-dame-saigon', name: 'Notre-Dame Cathedral of Saigon', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.7798, lng: 106.699, emoji: '⛪', blurb: 'Built in the 1880s with red bricks shipped from Marseille.' },
  { id: 'saigon-central-post-office', name: 'Saigon Central Post Office', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.78, lng: 106.7, emoji: '📮', blurb: 'A working post office under a grand 19th century iron vault.' },
  { id: 'independence-palace', name: 'Independence Palace', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.777, lng: 106.6953, emoji: '🏛️', blurb: 'A 1960s time capsule, war rooms and rooftop helipad included.' },
  { id: 'cu-chi-tunnels', name: 'Cu Chi Tunnels', city: 'Cu Chi', region: 'Ho Chi Minh City', country: 'Vietnam', cc: 'VN', lat: 11.142, lng: 106.462, emoji: '🕳️', blurb: 'Part of a 250 kilometre underground network you can crawl through.' },
  { id: 'christ-of-vung-tau', name: 'Christ of Vung Tau', city: 'Vung Tau', region: 'Ba Ria-Vung Tau', country: 'Vietnam', cc: 'VN', lat: 10.3266, lng: 107.0843, emoji: '🙌', blurb: 'A 32 metre statue with a staircase inside and sea views on top.' },
  { id: 'chan-may-port', name: 'Chan May Port', city: 'Chan May', region: 'Thua Thien Hue', country: 'Vietnam', cc: 'VN', lat: 16.333, lng: 108.0, emoji: '⚓', blurb: 'A quiet bay halfway between Hue and Da Nang.' },
  { id: 'hue-imperial-city', name: 'Hue Imperial City', city: 'Hue', region: 'Thua Thien Hue', country: 'Vietnam', cc: 'VN', lat: 16.4698, lng: 107.5796, emoji: '🏯', blurb: 'The walled citadel of the Nguyen emperors beside the Perfume River.' },
  { id: 'thien-mu-pagoda', name: 'Thien Mu Pagoda', city: 'Hue', region: 'Thua Thien Hue', country: 'Vietnam', cc: 'VN', lat: 16.4534, lng: 107.5446, emoji: '🗼', blurb: 'A seven-storey tower above the Perfume River since 1601.' },
  { id: 'marble-mountains', name: 'Marble Mountains', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 16.004, lng: 108.263, emoji: '⛰️', blurb: 'Five limestone peaks full of caves, shrines and pagodas.' },
  { id: 'lady-buddha', name: 'Lady Buddha, Linh Ung Pagoda', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 16.1001, lng: 108.2778, emoji: '🤍', blurb: 'Vietnam\'s tallest Buddha statue at 67 metres, facing the sea.' },
  { id: 'my-khe-beach', name: 'My Khe Beach', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 16.06, lng: 108.247, emoji: '🌊', blurb: 'Da Nang\'s long golden city beach.' },
  { id: 'hai-van-pass', name: 'Hai Van Pass', city: 'Da Nang', region: '', country: 'Vietnam', cc: 'VN', lat: 16.199, lng: 108.132, emoji: '🛵', blurb: 'The "Ocean Cloud Pass", 21 kilometres of cliff-edge hairpins.' },
  { id: 'ha-long-cruise-port', name: 'Ha Long International Cruise Port', city: 'Ha Long', region: 'Quang Ninh', country: 'Vietnam', cc: 'VN', lat: 20.951, lng: 107.048, emoji: '🚢', blurb: 'The gateway to almost 2,000 limestone islands.' },
  { id: 'sung-sot-cave', name: 'Sung Sot Cave', city: 'Ha Long', region: 'Quang Ninh', country: 'Vietnam', cc: 'VN', lat: 20.844, lng: 107.092, emoji: '🦇', blurb: '"Surprise Cave", the biggest grotto in Ha Long Bay.' },
  { id: 'luon-cave', name: 'Luon Cave', city: 'Ha Long', region: 'Quang Ninh', country: 'Vietnam', cc: 'VN', lat: 20.8534, lng: 107.0946, emoji: '🛶', blurb: 'Row under a low stone arch into a hidden emerald lagoon, monkeys included.' },
  { id: 'ti-top-island', name: 'Ti Top Island', city: 'Ha Long', region: 'Quang Ninh', country: 'Vietnam', cc: 'VN', lat: 20.859, lng: 107.08, emoji: '🏝️', blurb: 'Climb 400 steps for the classic view over the bay.' },
  { id: 'temple-of-literature', name: 'Temple of Literature', city: 'Hanoi', region: '', country: 'Vietnam', cc: 'VN', lat: 21.0286, lng: 105.8355, emoji: '📜', blurb: 'Vietnam\'s first university, founded in 1076.' },
  { id: 'ho-chi-minh-mausoleum', name: 'Ho Chi Minh Mausoleum', city: 'Hanoi', region: '', country: 'Vietnam', cc: 'VN', lat: 21.0368, lng: 105.8346, emoji: '🏛️', blurb: 'A granite landmark on Ba Dinh Square.' },
  { id: 'victoria-peak', name: 'Victoria Peak', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2759, lng: 114.1455, emoji: '🌃', blurb: 'The classic skyline view, 552 metres above the harbour.' },
  { id: 'tsim-sha-tsui-clock-tower', name: 'Clock Tower & Victoria Harbour', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2936, lng: 114.1695, emoji: '🕰️', blurb: 'A 1915 railway clock tower on the harbourfront promenade.' },
  { id: 'tian-tan-buddha', name: 'Tian Tan Buddha', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.254, lng: 113.905, emoji: '🧘', blurb: 'A 34 metre bronze Buddha up 268 steps on Lantau Island.' },
  { id: 'kai-tak-cruise-terminal', name: 'Kai Tak Cruise Terminal', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.3066, lng: 114.2129, emoji: '🚢', blurb: 'A cruise terminal built on the old airport runway.' },
  { id: 'temple-street-night-market', name: 'Temple Street Night Market', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.3063, lng: 114.17, emoji: '🏮', blurb: 'Neon, street food and fortune tellers after dark.' },
  { id: 'hong-kong-disneyland', name: 'Hong Kong Disneyland', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.313, lng: 114.0413, emoji: '🏰', blurb: 'A castle with Lantau\'s green mountains behind it.' },
  // ── More around the cruise ports (December 2026). Coordinates from OpenStreetMap.
  { id: 'lamai-beach', name: 'Lamai Beach', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.4625, lng: 100.045, emoji: '🏖️', blurb: 'Samui\'s second beach, calmer than Chaweng, with granite boulders at the end.' },
  { id: 'hin-ta-hin-yai', name: 'Hin Ta & Hin Yai (Grandfather & Grandmother Rocks)', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.452, lng: 100.0397, emoji: '🪨', blurb: 'Two famously cheeky rocks by the sea near Lamai.' },
  { id: 'choeng-mon-beach', name: 'Choeng Mon Beach', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5733, lng: 100.0811, emoji: '🌴', blurb: 'A quiet crescent bay on the north-east corner of the island.' },
  { id: 'mae-nam-beach', name: 'Mae Nam Beach', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5785, lng: 99.9886, emoji: '🥥', blurb: 'Coconut palms, soft sand and Ko Pha-ngan on the horizon.' },
  { id: 'wat-plai-laem', name: 'Wat Plai Laem', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.5711, lng: 100.067, emoji: '🪷', blurb: 'An 18-armed Guanyin rising out of a lake full of fish.' },
  { id: 'secret-buddha-garden', name: 'Secret Buddha Garden', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.4827, lng: 99.9948, emoji: '🗿', blurb: 'Mossy statues hidden in the hills, carved by a retired fruit farmer.' },
  { id: 'lad-koh-viewpoint', name: 'Lad Koh Viewpoint', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.4989, lng: 100.0598, emoji: '🌅', blurb: 'The roadside lookout between Chaweng and Lamai, best at sunrise.' },
  { id: 'nathon-pier', name: 'Nathon Pier', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.536, lng: 99.9308, emoji: '⛴️', blurb: 'The ferry town on the west coast, facing the sunset.' },
  { id: 'wat-khunaram', name: 'Wat Khunaram', city: 'Ko Samui', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.4498, lng: 100.0006, emoji: '🙏', blurb: 'The temple of the mummified monk in sunglasses.' },
  { id: 'haad-rin', name: 'Haad Rin Beach', city: 'Ko Pha-ngan', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 9.6767, lng: 100.0681, emoji: '🌕', blurb: 'Home of the Full Moon Party.' },
  { id: 'koh-tao', name: 'Ko Tao', city: 'Ko Tao', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 10.0922, lng: 99.8395, emoji: '🐢', blurb: 'Turtle Island, where half the backpackers of Asia learn to dive.' },
  { id: 'koh-nang-yuan', name: 'Ko Nang Yuan', city: 'Ko Tao', region: 'Surat Thani', country: 'Thailand', cc: 'TH', lat: 10.1151, lng: 99.8141, emoji: '🏝️', blurb: 'Three islets tied together by one strip of white sand.' },
  { id: 'iconsiam', name: 'ICONSIAM', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.7268, lng: 100.5103, emoji: '🛍️', blurb: 'A riverside mall with a floating market indoors.' },
  { id: 'chatuchak-market', name: 'Chatuchak Weekend Market', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.8003, lng: 100.5511, emoji: '🧺', blurb: 'Thousands of stalls in one giant weekend maze.' },
  { id: 'khao-san-road', name: 'Khao San Road', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.7589, lng: 100.4973, emoji: '🎒', blurb: 'The backpacker street that never goes to bed.' },
  { id: 'yaowarat-road', name: 'Yaowarat Road, Chinatown', city: 'Bangkok', region: '', country: 'Thailand', cc: 'TH', lat: 13.7412, lng: 100.5083, emoji: '🥢', blurb: 'Neon signs and some of the best street food in the city.' },
  { id: 'pattaya-floating-market', name: 'Pattaya Floating Market', city: 'Pattaya', region: 'Chonburi', country: 'Thailand', cc: 'TH', lat: 12.8686, lng: 100.9065, emoji: '🛶', blurb: 'Wooden walkways and boats selling snacks on the water.' },
  { id: 'saigon-opera-house', name: 'Saigon Opera House', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.7767, lng: 106.7032, emoji: '🎭', blurb: 'A French theatre from around 1900, still putting on shows.' },
  { id: 'bitexco-tower', name: 'Bitexco Financial Tower', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.7719, lng: 106.7045, emoji: '🚁', blurb: 'The lotus-shaped tower with a helipad sticking out of its side.' },
  { id: 'jade-emperor-pagoda', name: 'Jade Emperor Pagoda', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.7915, lng: 106.6977, emoji: '🐢', blurb: 'Incense, carved gods and a pond full of turtles.' },
  { id: 'tan-dinh-church', name: 'Tan Dinh Church', city: 'Ho Chi Minh City', region: '', country: 'Vietnam', cc: 'VN', lat: 10.7884, lng: 106.6906, emoji: '🩷', blurb: 'The bright pink church everyone photographs.' },
  { id: 'hoi-an-market', name: 'Hoi An Old Town & Market', city: 'Hoi An', region: 'Quang Nam', country: 'Vietnam', cc: 'VN', lat: 15.8768, lng: 108.3313, emoji: '🏮', blurb: 'Yellow walls, silk lanterns and a riverside market.' },
  { id: 'hanoi-train-street', name: 'Hanoi Train Street', city: 'Hanoi', region: '', country: 'Vietnam', cc: 'VN', lat: 21.0296, lng: 105.8433, emoji: '🚂', blurb: 'Trains squeeze past the cafes with very little to spare.' },
  { id: 'star-ferry-tst', name: 'Star Ferry, Tsim Sha Tsui', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2935, lng: 114.168, emoji: '⛴️', blurb: 'The green and white ferries have crossed the harbour since the 1880s.' },
  { id: 'hk-observation-wheel', name: 'Hong Kong Observation Wheel', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2853, lng: 114.1618, emoji: '🎡', blurb: 'A 60 metre wheel on the Central harbourfront.' },
  { id: 'man-mo-temple', name: 'Man Mo Temple', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2839, lng: 114.1502, emoji: '🧧', blurb: 'Giant incense coils hang from the ceiling.' },
  { id: 'central-mid-levels-escalator', name: 'Central-Mid-Levels Escalator', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2791, lng: 114.1508, emoji: '🪜', blurb: 'The longest covered outdoor escalator system in the world.' },
  { id: 'ladies-market', name: 'Ladies\' Market, Mong Kok', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.3177, lng: 114.1709, emoji: '👜', blurb: 'A street of stalls made for bargaining.' },
  { id: 'monster-building', name: 'Monster Building', city: 'Hong Kong', region: '', country: 'Hong Kong', cc: 'HK', lat: 22.2841, lng: 114.212, emoji: '🏢', blurb: 'Stacked flats around a courtyard, seen in Transformers.' },
  { id: 'gardens-by-the-bay', name: 'Gardens by the Bay', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.2811, lng: 103.865, emoji: '🌷', blurb: 'Cooled glass domes and a garden city beside the bay.' },
  { id: 'haji-lane', name: 'Haji Lane', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.3012, lng: 103.8587, emoji: '🎨', blurb: 'A skinny lane of murals, shops and cafes in Kampong Glam.' },
  { id: 'clarke-quay', name: 'Clarke Quay', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.2882, lng: 103.8464, emoji: '🍹', blurb: 'Riverside warehouses turned into bars and restaurants.' },
  { id: 'singapore-botanic-gardens', name: 'Singapore Botanic Gardens', city: 'Singapore', region: '', country: 'Singapore', cc: 'SG', lat: 1.3146, lng: 103.8156, emoji: '🌺', blurb: 'A UNESCO World Heritage garden with over a thousand orchids.' },
];
