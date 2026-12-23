-- Webcams and traffic cameras, part 2 of 2: the starting links. The site only links to each
-- camera's own page and never copies or embeds its pictures. Administrators add, reword or
-- switch them off in Admin → Travel. Checked in a browser
-- on 23 Dec 2026: the four that start hidden were offline (Junction 9, Gallows Point) or could
-- not be confirmed (Traeth Bychan, Menai Strait and Snowdonia).
insert into public.travel_links (category, title_en, title_cy, description_en, description_cy, url, sort, active) values
  ('traffic_camera', 'Black Bridge, Holyhead', 'Black Bridge, Caergybi', null, null, 'https://traffic.wales/cctv-cameras/a55#TSWA01806', 10, true),
  ('traffic_camera', 'Junction 1, Kingsland', 'Cyffordd 1, Kingsland', 'Westbound', 'Tua''r gorllewin', 'https://traffic.wales/cctv-cameras/a55#TSWA00623', 20, true),
  ('traffic_camera', 'Junction 2, Tŷ Mawr', 'Cyffordd 2, Tŷ Mawr', 'Eastbound', 'Tua''r dwyrain', 'https://traffic.wales/cctv-cameras/a55#TSWA00622', 30, true),
  ('traffic_camera', 'Junction 3, Pen Caledog', 'Cyffordd 3, Pen Caledog', 'Eastbound', 'Tua''r dwyrain', 'https://traffic.wales/cctv-cameras/a55#TSWA00621', 40, true),
  ('traffic_camera', 'Junction 4, Dalar Hir', 'Cyffordd 4, Dalar Hir', 'Eastbound', 'Tua''r dwyrain', 'https://traffic.wales/cctv-cameras/a55#TSWA01805', 50, true),
  ('traffic_camera', 'Junction 8, Pant Lodge', 'Cyffordd 8, Pant Lodge', 'Eastbound', 'Tua''r dwyrain', 'https://traffic.wales/cctv-cameras/a55#TSWA00619', 60, true),
  ('traffic_camera', 'Junction 8a, Britannia Bridge', 'Cyffordd 8a, Pont Britannia', 'Anglesey side', 'Ochr Môn', 'https://traffic.wales/cctv-cameras/a55#TSWA00618', 70, true),
  ('traffic_camera', 'Britannia Bridge, mainland', 'Pont Britannia, y tir mawr', 'Bangor side', 'Ochr Bangor', 'https://traffic.wales/cctv-cameras/a55#TSWA00617', 80, true),
  ('traffic_camera', 'Junction 9, Treborth', 'Cyffordd 9, Treborth', 'Westbound, towards the bridge', 'Tua''r gorllewin, at y bont', 'https://traffic.wales/cctv-cameras/a55#TSWA00616', 90, false),
  ('webcam', 'Trearddur Bay', 'Bae Trearddur', 'The main beach, from Trearddur Bay Weather Station.', 'Y prif draeth, gan Orsaf Dywydd Bae Trearddur.', 'https://trearddurbay.org/webcam/', 10, true),
  ('webcam', 'Holyhead harbour', 'Harbwr Caergybi', 'Boats and the harbour, from Holyhead Sailing Club.', 'Cychod a''r harbwr, o Glwb Hwylio Caergybi.', 'https://www.camsecure.co.uk/holyhead_webcam.html', 20, true),
  ('webcam', 'Rhosneigr beach', 'Traeth Rhosneigr', 'The beach, from the Funsport surf shop.', 'Y traeth, o siop syrffio Funsport.', 'https://www.camsecure.co.uk/rhosneigr_beach_webcam.html', 30, true),
  ('webcam', 'Cemaes harbour', 'Harbwr Cemaes', 'The harbour, breakwater and moored boats.', 'Yr harbwr, y morglawdd a''r cychod wrth angor.', 'https://www.camsecure.co.uk/cemaes_bay_harbour.html', 40, true),
  ('webcam', 'Cemaes inner harbour', 'Harbwr mewnol Cemaes', 'Along the harbour wall.', 'Ar hyd wal yr harbwr.', 'https://www.camsecure.co.uk/anglesey_cemaes_harbour.html', 50, true),
  ('webcam', 'Cemaes Bay', 'Bae Cemaes', 'Across the bay from Traeth Bach to Traeth Mawr, from The Moorings.', 'Ar draws y bae o Draeth Bach i Draeth Mawr, o The Moorings.', 'https://www.camsecure.co.uk/cemaes-bay-from-the-moorings.html', 60, true),
  ('webcam', 'Lligwy beach', 'Traeth Lligwy', 'The beach, from Tyddyn Isaf caravan park.', 'Y traeth, o barc carafanau Tyddyn Isaf.', 'https://www.camsecure.co.uk/lligwy-beach-webcam.html', 70, true),
  ('webcam', 'Traeth Bychan', 'Traeth Bychan', 'The beach near Benllech, from Red Wharf Bay Sailing and Watersports Club.', 'Y traeth ger Benllech, gan Glwb Hwylio a Chwaraeon Dŵr Red Wharf Bay.', 'https://www.redwharfbaysc.co.uk/web-cam', 80, false),
  ('webcam', 'Gallows Point, Beaumaris', 'Gallows Point, Biwmares', 'The Menai Strait, from North West Venturers Yacht Club.', 'Afon Menai, o Glwb Hwylio North West Venturers.', 'https://www.camsecure.co.uk/beaumaris_webcam.html', 90, false),
  ('webcam', 'Menai Strait and Snowdonia', 'Afon Menai ac Eryri', 'Across the boatyard and the Strait to the mountains, from ABC Powermarine in Beaumaris.', 'Ar draws yr iard gychod a''r Fenai at y mynyddoedd, gan ABC Powermarine ym Miwmares.', 'https://www.abcpm.co.uk/webcam', 100, false);
