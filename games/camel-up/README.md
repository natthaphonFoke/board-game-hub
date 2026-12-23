# Camel Up: 2nd Edition (2018) — Board Game Hub Module

บอร์ดเกมแข่งอูฐมัลติเพลเยอร์เรียลไทม์สำหรับ 3–8 คน อ้างอิงกติกาทางการ 2nd Edition (Pretzel Games / Eggertspiele) ครบ 100% ผสานเข้ากับ **Board Game Hub**

## วิธีรัน
จากโฟลเดอร์หลักของ `board-game-hub`:
```bash
npm install
npm start
```
เปิดเบราว์เซอร์ที่ `http://localhost:3000/games/camel-up/` (หรือเข้าผ่านหน้า Hub `http://localhost:3000`)

## เล่นกับเพื่อนผ่าน LAN / Tunnel / Discord
- **LAN / Wi-Fi เดียวกัน**: แชร์ลิงก์ LAN ที่แสดงใน Terminal หรือกดปุ่มรหัสห้องเพื่อคัดลอกลิงก์ `?room=XXXX`
- **ออนไลน์ผ่าน Cloudflare Tunnel**: รัน `./tunnel.sh` (หรือ `tunnel.bat` / หน้า `/host`) แล้วส่งลิงก์ให้เพื่อนพร้อมคุยเสียงผ่าน Discord
- **ลองเล่นคนเดียว / เทสต์ 6–8 คน**: กด `+ บอท AI` ใน Lobby ได้ทันที

## รัน Unit Tests
```bash
npm run test:camel-up
# หรือรันทั้ง Hub
npm test
```

## รายชื่อไฟล์ภาพใน `public/assets/`
รองรับภาพประกอบ WebP คมชัด และ fallback เป็น SVG/CSS อัตโนมัติหากไฟล์ใดหายไป:
- `cover.webp` — ภาพปกเกมบนหน้า Hub และ Lobby
- `board_bg.webp` — กระดานสนามแข่ง 16 ช่อง (16:9)
- `camels/camel_{blue,yellow,green,red,purple,white,black}.webp` — อูฐแข่ง 5 สี + อูฐบ้า 2 ตัว
- `chars/char_{explorer,tycoon,merchant,lady,photographer,sultan,archaeologist,fortuneteller}.webp` — รูปตัวละครทั้ง 8 ตัว
- `tickets/ticket_{blue,yellow,green,red,purple}_{5,3,2}.webp` — ตั๋วเดิมพันประจำเลก
- `finish/finish_{blue,yellow,green,red,purple}.webp` — การ์ดเดิมพันรวม
- `ui/pyramid.webp`, `ui/start_marker.webp`, `ui/coin_1.webp`, `ui/coin_5.webp`, `ui/spectator_cheering.webp`, `ui/spectator_booing.webp`
