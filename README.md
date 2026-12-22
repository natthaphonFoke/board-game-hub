# 🎲 Board Game Hub — Self-Hosted Edition

ศูนย์รวมบอร์ดเกมออนไลน์แบบโฮสต์บนเครื่องของคุณเอง (**0 บาท**, ไม่ต้องพึ่ง Google Cloud / Firebase) รันเกมทั้งหมดบน **พอร์ตเดียว (`3000`)** เพื่อแชร์ลิงก์เดียวให้เพื่อนเข้าเล่นได้ทันทีทั้งในวง Wi-Fi (LAN) และผ่านอินเทอร์เน็ตด้วย **Cloudflare Tunnel**

## 🎮 เกมที่รวมอยู่ใน Hub

| เกม | เส้นทาง (Route) | ระบบ Multiplayer / บันทึกข้อมูล |
|---|---|---|
| **Board Game Hub** | `/` | รวมรายชื่อเกม + ห้องที่กำลังเล่นอยู่ของทุกเกม + Quick Join ด้วยรหัสห้อง |
| **I'm the Boss! VTT** | `/games/im-the-boss` | Real-time Socket.IO + บันทึกสถานะห้องอัตโนมัติใน SQLite (`./data/vtt.sqlite`) |
| **SKULL (Skull & Roses)** | `/games/skull/` | Real-time SSE ออนไลน์ 3–6 คน + บอท AI 3 บุคลิก + Pass & Play |

---

## 💿 วิธีที่ง่ายที่สุด: ตัวติดตั้ง Windows `.exe` (ไม่ต้องลง Node.js หรือโปรแกรมเสริมใดๆ)

1. ดาวน์โหลดไฟล์ **`BoardGameHub-Setup-v1.0.0.exe`** จากหน้า [Releases](https://github.com/natthaphonFoke/board-game-hub/releases)
2. ดับเบิลคลิกติดตั้ง (ไม่ต้องใช้สิทธิ์ Admin — ติดตั้งลงโฟลเดอร์ผู้ใช้พร้อมไอคอนบน Desktop และ Start Menu)
3. กดเปิด **Board Game Hub** -> หน้า **Host Control Panel** (`http://localhost:3000/host`) จะเปิดขึ้นอัตโนมัติ:
   - กด **🎲 เปิดหน้า Board Game Hub** เพื่อเข้าเล่นได้ทันที
   - กด **▶ เปิดลิงก์ออนไลน์ (Cloudflare Tunnel)** เพื่อรับลิงก์ `https://xxxx.trycloudflare.com` ส่งให้เพื่อนเล่นผ่านเน็ตได้ฟรีทันที
   - กด **⏻ ปิดเซิร์ฟเวอร์** เมื่อเล่นเสร็จ

---

## 🚀 วิธีที่ 1: รันด้วย Node.js โดยตรง (Windows / Mac / Linux)

### สิ่งที่ต้องมีในเครื่อง
1. **Node.js เวอร์ชัน 20 หรือ 22 (LTS)** — ดาวน์โหลดจาก [nodejs.org](https://nodejs.org)
2. **Cloudflare Tunnel (`cloudflared`)** *(เฉพาะเมื่อต้องการให้เพื่อนเล่นผ่านอินเทอร์เน็ต)*:
   - **Windows:** เปิด PowerShell แล้วรัน `winget install Cloudflare.cloudflared`
   - **macOS:** `brew install cloudflared`
   - **Linux:** ดาวน์โหลดแพ็กเกจจาก [Cloudflare Downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)

### ขั้นตอนเปิดเซิร์ฟเวอร์
```bash
git clone https://github.com/natthaphonFoke/board-game-hub.git
cd board-game-hub
```

- **Windows:** ดับเบิลคลิกไฟล์ `start.bat` (จะรัน `npm install` ให้อัตโนมัติครั้งแรกและเปิดพอร์ต `3000`)
- **macOS / Linux:** รัน `./start.sh` (หรือ `npm install && npm start`)

เมื่อเซิร์ฟเวอร์ทำงาน จะแสดงลิงก์สำหรับเปิดเล่นทันที:
- บนเครื่องตัวเอง: `http://localhost:3000`
- เพื่อนในวง Wi-Fi เดียวกัน: `http://<IP-เครื่องคุณ>:3000` (แสดงในหน้าจอ Console อัตโนมัติ)

### เปิดลิงก์ออนไลน์ให้เพื่อนเล่นผ่านเน็ต (ฟรี ไม่ต้อง Forward Port)
เปิดอีก 1 หน้าต่างแล้วรัน:
- **Windows:** ดับเบิลคลิก `tunnel.bat`
- **macOS / Linux:** รัน `./tunnel.sh`

หรือรันคำสั่งตรง:
```bash
cloudflared tunnel --url http://localhost:3000
```
Cloudflare จะออกลิงก์ HTTPS สาธารณะ (เช่น `https://xxxx-xxxx.trycloudflare.com`) ให้คัดลอกส่งให้เพื่อนเข้าหน้า Hub เล่นได้ทั้ง **I'm the Boss!** และ **SKULL** ผ่านลิงก์เดียวเลยครับ (รองรับ WebSocket/Socket.IO และ SSE ครบถ้วน)

---

## 🐳 วิธีที่ 2: รันด้วย Docker / Docker Compose

### รันเฉพาะ Hub บนเครื่อง (LAN / localhost)
```bash
docker compose up -d --build
```
ไฟล์ฐานข้อมูล SQLite ของ `I'm the Boss!` จะถูกเก็บไว้ที่โฟลเดอร์ `./data/vtt.sqlite` บนเครื่องคุณ ไม่หายแม้รีสตาร์ทคอนเทนเนอร์

### รัน Hub + Cloudflare Quick Tunnel (ได้ลิงก์ `trycloudflare.com` อัตโนมัติ ไม่ต้องมีบัญชี Cloudflare)
```bash
docker compose --profile quick-tunnel up --build
```
ดูลิงก์ `https://xxxx.trycloudflare.com` ได้จาก log ของ `quick-tunnel`

### รัน Hub + Cloudflare Named Tunnel (ใช้โดเมนถาวรของตัวเอง ฟรี)
1. สร้าง Tunnel ใน **Cloudflare Zero Trust → Networks → Tunnels** แล้วชี้ Public Hostname มาที่ `http://hub:3000`
2. คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่า `CLOUDFLARE_TUNNEL_TOKEN=...`
3. รัน:
   ```bash
   docker compose --profile tunnel up -d --build
   ```

---

## ⚙️ การตั้งค่าเพิ่มเติม (`.env`)

คัดลอก `.env.example` เป็น `.env` หากต้องการปรับค่า:

| ตัวแปร | ค่าเริ่มต้น | คำอธิบาย |
|---|---|---|
| `PORT` | `3000` | พอร์ตของเซิร์ฟเวอร์ |
| `HOST` | `0.0.0.0` | อินเทอร์เฟซที่รับการเชื่อมต่อ (`0.0.0.0` เพื่อให้เพื่อนใน LAN/Docker เข้าได้) |
| `DATA_DIR` | `./data` | โฟลเดอร์เก็บไฟล์ SQLite (`vtt.sqlite`) |
| `EMPTY_ROOM_TTL_MS` | `20000` | เวลาหน่วง (ms) ก่อนลบห้อง I'm the Boss! ที่ไม่มีผู้เล่นเหลืออยู่ |
| `CLOUDFLARE_TUNNEL_TOKEN` | *(ว่าง)* | Token สำหรับ Docker Named Tunnel (`--profile tunnel`) |

---

## 🧪 รันชุดทดสอบ (Tests)

```bash
# ทดสอบทั้งหมด (กติกา Skull + E2E Hub/I'm the Boss!/Skull)
npm test

# ทดสอบเฉพาะกติกา Skull & AI
npm run test:skull

# ทดสอบเฉพาะเซิร์ฟเวอร์ Hub + I'm the Boss! + Skull E2E
npm run test:e2e
```

---

## ➕ การเพิ่มบอร์ดเกมใหม่ในอนาคต

1. สร้างโฟลเดอร์เกมใหม่ใน `games/<game-id>/` พร้อม Express router
2. Mount เส้นทาง `/games/<game-id>` ใน `server.js` และรวมห้องออนไลน์ใน `/api/rooms`
3. เพิ่มรายการเกมใน `games.json` — หน้า Hub จะแสดงการ์ดเกมใหม่ให้อัตโนมัติทันที!
