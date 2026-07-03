import { useEffect, useRef, useState } from 'react'
import { useRescue } from '../context/RescueContext'
import { useAuth } from '../context/AuthContext'
import {
  getRoute,
  getHazardAwareMultiStopRoute,
  findHazardsNearBoatRoute,
  findHazardLinesNearRoute,
  getUserPosition,
  formatDuration,
  formatDistance,
} from '../utils/routing'
import { shelters } from '../data/shelters'
import { UsersIcon, MedicalIcon, AlertIcon, MapPinIcon, NavigationIcon, CheckIcon, XIcon } from './Icons'

// ───────────────────────────────────────────────
// แผนที่สนามกู้ภัย — หัวใจของระบบใหม่ (แทน dispatch)
// - หมุดคำขอทั้งหมด (pending/assigned) สีตามความเร่งด่วน
// - กดหมุด → การ์ดจัดการ (รับเรื่อง / ออกเดินทาง / รับเข้าศูนย์ / นำทาง)
// - แชร์ตำแหน่งสดของทีม พ่วงสถานะเรือ/รถ (ปกติ/น้ำมันหมด/เสีย/ขอกำลังเสริม) ให้ทีมอื่นเห็น
// ใช้ Leaflet ผ่าน window.L (imperative) ตามแพตเทิร์นเดียวกับหน้าแผนที่หลัก
// ───────────────────────────────────────────────

const shelterById = (id) => shelters.find((s) => s.id === id) || null

// สีหมุดคำขอ: ผู้ป่วย=แดง · กำลังไป=น้ำเงิน · รออื่น ๆ=ส้ม
function reqColor(r) {
  if (r.status === 'assigned') return '#1D4ED8'
  if (r.hasPatient) return '#DC2626'
  return '#B45309'
}

function pinIcon(L, color) {
  return L.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="0 0 32 42">
      <g filter="drop-shadow(0 2px 2px rgba(0,0,0,.35))">
        <path d="M16 2C8.82 2 3 7.82 3 15c0 9.5 13 25 13 25s13-15.5 13-25C29 7.82 23.18 2 16 2z" fill="${color}" stroke="white" stroke-width="2.5"/>
        <circle cx="16" cy="15" r="5.5" fill="white"/>
      </g></svg>`,
    className: '', iconSize: [30, 40], iconAnchor: [15, 40], popupAnchor: [0, -40],
  })
}

function multiPinIcon(L, color, orderNo) {
  return L.divIcon({
    html: `
      <div class="multi-pin">
        <svg xmlns="http://www.w3.org/2000/svg" width="30" height="40" viewBox="0 0 32 42">
          <g filter="drop-shadow(0 2px 2px rgba(0,0,0,.35))">
            <path d="M16 2C8.82 2 3 7.82 3 15c0 9.5 13 25 13 25s13-15.5 13-25C29 7.82 23.18 2 16 2z" fill="${color}" stroke="white" stroke-width="2.5"/>
            <circle cx="16" cy="15" r="5.5" fill="white"/>
          </g>
        </svg>
        ${orderNo ? `<span class="multi-pin-order">${orderNo}</span>` : ''}
      </div>
    `,
    className: '',
    iconSize: [34, 44],
    iconAnchor: [17, 42],
    popupAnchor: [0, -40],
  })
}

// สถานะเรือ/รถของทีม — กดเลือก ไม่ต้องพิมพ์ (พ่วงกับหมุดตำแหน่งสด)
export const MARKER_STATUS = [
  { v: 'ok', label: 'ปกติ', emoji: '🚤' },
  { v: 'out_of_fuel', label: 'น้ำมันหมด', emoji: '⛽' },
  { v: 'broken', label: 'เรือเสีย/ล่ม', emoji: '🛟' },
  { v: 'need_backup', label: 'ขอกำลังเสริม', emoji: '🆘' },
]
const MARKER_STATUS_MAP = Object.fromEntries(MARKER_STATUS.map((s) => [s.v, s]))
const markerStatusLabel = (v) => MARKER_STATUS_MAP[v]?.label || 'ปกติ'
// ป้ายมุมหมุด (เฉพาะสถานะที่ไม่ปกติ) — สีตามความเร่งด่วน
const MARKER_BADGE = {
  out_of_fuel: { t: '⛽', bg: '#B45309' },
  broken: { t: '⚠', bg: '#DC2626' },
  need_backup: { t: 'SOS', bg: '#DC2626' },
}
function meIcon(L) {
  return L.divIcon({
    html: `<div style="width:16px;height:16px;background:#0EA5E9;border:3px solid #fff;border-radius:50%;box-shadow:0 0 0 6px rgba(14,165,233,.25)"></div>`,
    className: '', iconSize: [16, 16], iconAnchor: [8, 8],
  })
}

// ── หมุดตำแหน่งสดของทีม (Level 1) ──
const STALE_MS = 120 * 1000 // ไม่อัปเดตเกิน 2 นาที = ถือว่าสัญญาณหลุด/ออฟไลน์
// สีหมุดทีมสด — เลี่ยงสีของหมุดคำขอ (แดง #DC2626 / ส้ม #B45309 / น้ำเงิน #1D4ED8) กันสับสน
// นำด้วยเหลือง แล้วตามด้วยเฉดที่ต่างชัดเพื่อให้แต่ละทีมแยกออกจากกัน
const TEAM_COLORS = ['#EAB308', '#14B8A6', '#A855F7', '#EC4899', '#84CC16', '#06B6D4']
function teamColor(id) {
  let h = 0
  for (let i = 0; i < (id || '').length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return TEAM_COLORS[h % TEAM_COLORS.length]
}
function agoText(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  return s < 60 ? `${s} วิที่แล้ว` : `${Math.round(s / 60)} นาทีที่แล้ว`
}
function teamLiveIcon(L, color, label, stale, mine, status) {
  const ring = mine ? `box-shadow:0 0 0 4px ${color}40, 0 0 0 8px ${color}22;` : `box-shadow:0 0 0 5px ${color}22;`
  const b = MARKER_BADGE[status]
  const emoji = MARKER_STATUS_MAP[status]?.emoji
  // ป้ายสถานะใหญ่ ชัด ๆ บนแผนที่ — วงกลมขาวขอบสีตามความเร่งด่วน + อิโมจิตัวโต
  const badge = b
    ? `<span style="position:absolute;top:-14px;right:-15px;width:28px;height:28px;display:flex;align-items:center;justify-content:center;background:#fff;border:2.5px solid ${b.bg};border-radius:50%;font-size:17px;box-shadow:0 2px 5px rgba(0,0,0,.4)">${emoji}</span>`
    : ''
  return L.divIcon({
    html: `<div style="opacity:${stale ? 0.4 : 1};display:flex;flex-direction:column;align-items:center;font-family:sans-serif">
      <div style="position:relative;width:20px;height:20px;background:${color};border:3px solid #fff;border-radius:50%;${ring}">${badge}</div>
      <span style="margin-top:4px;background:${color};color:#fff;font-size:11px;font-weight:700;padding:2px 7px;border-radius:8px;white-space:nowrap;line-height:1.4">${label}${mine ? ' ·คุณ' : ''}${stale ? ' ⚠' : ''}</span>
    </div>`,
    className: '', iconSize: [20, 42], iconAnchor: [10, 10],
  })
}
// หมุดมุมโซนระหว่างวาด (มีเลขกำกับลำดับ)
function cornerIcon(L, color, n) {
  return L.divIcon({
    html: `<div style="width:20px;height:20px;background:${color};border:2px solid #fff;border-radius:50%;color:#fff;font:700 11px sans-serif;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.4)">${n}</div>`,
    className: '', iconSize: [20, 20], iconAnchor: [10, 10],
  })
}

const HAZARD_TYPES = [
  { v: 'strong_current', label: 'กระแสน้ำแรง', emoji: '🌊' },
  { v: 'blocked', label: 'สิ่งกีดขวาง', emoji: '🪵' },
  { v: 'car_block', label: 'รถจอดขวาง', emoji: '🚗' },
  { v: 'low_wire', label: 'สายไฟต่ำ', emoji: '⚡' },
  { v: 'shallow', label: 'น้ำตื้น', emoji: '⚠️' },
  { v: 'no_go', label: 'ห้ามผ่าน', emoji: '⛔' },
]

const HAZARD_MAP = Object.fromEntries(HAZARD_TYPES.map((h) => [h.v, h]))

function hazardIcon(L, type) {
  const h = HAZARD_MAP[type] || HAZARD_MAP.blocked

  return L.divIcon({
    html: `
      <div class="hazard-pin">
        <span>${h.emoji}</span>
      </div>
    `,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  })
}

function detourIcon(L, orderNo) {
  return L.divIcon({
    html: `
      <div class="detour-pin">
        <span>${orderNo || '+'}</span>
      </div>
    `,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  })
}

export default function RescueMap() {
  const { requests, teamLocations, teamZones, zoneDrafts, verifyRequest, claimRequest, markEnroute, markPickedUp, shareLocation, updateMyStatus, stopSharing, saveZone, clearZone, broadcastZoneDraft, clearZoneDraft } = useRescue()
  const { user } = useAuth()

  const mapRef = useRef(null)
  const mapInstance = useRef(null)
  const zoneLayerRef = useRef(null)   // โซนทีมที่บันทึกแล้ว (อยู่ใต้หมุด)
  const layerRef = useRef(null)       // หมุดคำขอ + เรือ + ตำแหน่งสดของทีม
  const draftLayerRef = useRef(null)  // โซนที่กำลังวาด (อยู่บนสุด)
  const routeLayerRef = useRef(null)  // เส้นนำทาง
  const meMarkerRef = useRef(null)
  const watchRef = useRef(null)       // id ของ geolocation.watchPosition
  const lastSentRef = useRef(0)       // เวลาส่งตำแหน่งล่าสุด (throttle)
  const sharingRef = useRef(false)    // ใช้เคลียร์ตอน unmount
  const didFlyRef = useRef(false)     // บินไปตำแหน่งตัวเองครั้งแรกที่ได้ fix
  const drawingRef = useRef(false)    // อ่านในตัวฟัง map click (ไม่ rebind ทุกครั้ง)
  const shareStatusRef = useRef('ok') // สถานะเรือ/รถปัจจุบัน ให้ตัวฟัง GPS อ่านตอนส่งตำแหน่ง
  const hazardRef = useRef(false)     // อ่านในตัวฟัง map click เพื่อปักจุด/เส้นอันตราย
  const hazardTypeRef = useRef('blocked')
  const hazardShapeRef = useRef('point')
  const detourRef = useRef(false)     // อ่านในตัวฟัง map click เพื่อปักจุดเลี่ยง

  const [selectedReqId, setSelectedReqId] = useState(null)
  const [route, setRoute] = useState(null)      // { distanceKm, durationMin, toCode }
  const [routing, setRouting] = useState(false)
  const [sharing, setSharing] = useState(false) // กำลังแชร์ตำแหน่งสดของทีมอยู่หรือไม่
  const [acquiringFix, setAcquiringFix] = useState(false) // กดแล้วแต่ยังรอ GPS จับสัญญาณครั้งแรก
  const [shareStatus, setShareStatus] = useState('ok') // ประเภท/สถานะเรือ-รถ ที่พ่วงกับหมุดสด
  const [drawingZone, setDrawingZone] = useState(false) // อยู่ในโหมดวาดโซนหรือไม่
  const [draftPoints, setDraftPoints] = useState([])    // มุมโซนที่ปักไว้ระหว่างวาด (สูงสุด 4)
  const [nowTick, setNowTick] = useState(Date.now()) // เดินเวลาเพื่อให้หมุด "ออฟไลน์" จางเองตามเวลา
  const [err, setErr] = useState('')
  const [multiMode, setMultiMode] = useState(false)
  const [selectedMultiIds, setSelectedMultiIds] = useState([])
  const [multiOrderIds, setMultiOrderIds] = useState([])
  const [multiBusy, setMultiBusy] = useState(false)
  const [hazardMode, setHazardMode] = useState(false)
  const [hazardType, setHazardType] = useState('blocked')
  const [hazardShape, setHazardShape] = useState('point') // point | line
  const [hazards, setHazards] = useState([])
  const [hazardLines, setHazardLines] = useState([])
  const [hazardLineDraft, setHazardLineDraft] = useState([])
  const [hazardWarnings, setHazardWarnings] = useState([])
  const [detourMode, setDetourMode] = useState(false)
  const [manualDetours, setManualDetours] = useState([])
  const [lastRouteDebug, setLastRouteDebug] = useState(null)

  const myZone = teamZones.find((z) => z.userId === user?.id) || null

  const SHARE_MIN_MS = 10 * 1000 // ส่งตำแหน่งถี่สุดทุก 10 วิ (กันเขียน DB รัว ๆ)

  // เห็นเฉพาะคำขอที่ยัง "เปิด" อยู่บนแผนที่
  const openReqs = requests.filter(
    (r) => (r.status === 'pending' || r.status === 'assigned') && r.pickupLat != null && r.pickupLng != null
  )
  const selectedReq = requests.find((r) => r.id === selectedReqId) || null

  const selectedMultiReqs = openReqs.filter((r) => selectedMultiIds.includes(r.id))

  const selectedMultiPeople = selectedMultiReqs.reduce(
    (sum, r) => sum + Number(r.people || 1),
    0
  )

  // init แผนที่ครั้งเดียว
  useEffect(() => {
    const L = window.L
    if (!L || !mapRef.current) return
    const map = L.map(mapRef.current, { center: [6.5380, 101.2815], zoom: 13, zoomControl: true })
    // subdomain 'a.' ตายตัว — ตรงกับ warmTiles → ใช้ tile ที่อุ่นไว้ตอนออฟไลน์ได้
    L.tileLayer('https://a.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors', maxZoom: 19,
    }).addTo(map)
    zoneLayerRef.current = L.layerGroup().addTo(map)  // โซนอยู่ล่างสุด
    layerRef.current = L.layerGroup().addTo(map)      // หมุดอยู่บนโซน
    draftLayerRef.current = L.layerGroup().addTo(map) // ร่างโซนอยู่บนสุด
    mapInstance.current = map
    // ปักมุมโซนเมื่อแตะแผนที่ (เฉพาะตอนอยู่ในโหมดวาด) — bind ครั้งเดียว อ่านสถานะจาก ref
    const onMapClick = (e) => {
      if (detourRef.current) {
        const point = { lat: e.latlng.lat, lng: e.latlng.lng }
        setManualDetours((items) => [
          ...items,
          {
            id: `DT-${Date.now()}`,
            label: `จุดเลี่ยง ${items.length + 1}`,
            lat: point.lat,
            lng: point.lng,
          },
        ])
        setHazardWarnings([])
        return
      }

      if (hazardRef.current) {
        const type = hazardTypeRef.current || 'blocked'
        const shape = hazardShapeRef.current || 'point'
        const h = HAZARD_MAP[type] || HAZARD_MAP.blocked
        const point = { lat: e.latlng.lat, lng: e.latlng.lng }

        if (shape === 'line') {
          setHazardLineDraft((pts) => [...pts, point])
          setHazardWarnings([])
          return
        }

        setHazards((items) => [
          ...items,
          {
            id: `HZ-${Date.now()}`,
            type,
            label: h.label,
            lat: point.lat,
            lng: point.lng,
          },
        ])

        setHazardWarnings([])
        return
      }

      if (!drawingRef.current) return
      setDraftPoints((pts) => (pts.length >= 4 ? pts : [...pts, { lat: e.latlng.lat, lng: e.latlng.lng }]))
    }
    map.on('click', onMapClick)
    const t = setTimeout(() => map.invalidateSize(), 150)
    const onResize = () => map.invalidateSize()
    window.addEventListener('resize', onResize)
    return () => {
      clearTimeout(t); window.removeEventListener('resize', onResize); map.off('click', onMapClick)
      map.remove(); mapInstance.current = null; layerRef.current = null; zoneLayerRef.current = null
      draftLayerRef.current = null; routeLayerRef.current = null; meMarkerRef.current = null
    }
  }, [])

  // sync สถานะโหมดวาดเข้า ref ให้ตัวฟัง map click อ่านได้
  useEffect(() => { drawingRef.current = drawingZone }, [drawingZone])

  // sync โหมดปัก hazard เข้า ref ให้ตัวฟัง map click อ่านได้
  useEffect(() => { hazardRef.current = hazardMode }, [hazardMode])
  useEffect(() => { hazardTypeRef.current = hazardType }, [hazardType])
  useEffect(() => { hazardShapeRef.current = hazardShape }, [hazardShape])
  useEffect(() => { detourRef.current = detourMode }, [detourMode])

  // เมื่อแผงข้างโผล่/หาย ความกว้างแผนที่เปลี่ยน → สั่ง Leaflet คำนวณขนาดใหม่ กันไทล์เพี้ยน
  useEffect(() => {
    const map = mapInstance.current
    if (!map) return
    const t = setTimeout(() => map.invalidateSize(), 80)
    return () => clearTimeout(t)
  }, [selectedReqId, drawingZone, sharing, multiMode, hazardMode, detourMode])

  // เดินเวลาเพื่ออัปเดตป้าย "อัปเดตเมื่อ…" และจางหมุดที่ค้าง
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30 * 1000)
    return () => clearInterval(t)
  }, [])

  // แชร์ตำแหน่งสด: ฟัง GPS ตลอดขณะเปิด แล้วส่งเข้า DB แบบ throttle
  useEffect(() => {
    sharingRef.current = sharing
    if (!sharing) return
    if (!navigator.geolocation) { setErr('อุปกรณ์นี้ไม่รองรับการระบุตำแหน่ง'); setSharing(false); setAcquiringFix(false); return }
    lastSentRef.current = 0 // ส่งทันทีในครั้งแรก
    didFlyRef.current = false
    setAcquiringFix(true) // เข้าสถานะ "กำลังขอตำแหน่ง…" จนกว่าจะได้พิกัดแรก
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude, lng = pos.coords.longitude
        setAcquiringFix(false) // ได้พิกัดแล้ว — แชร์อยู่จริง
        // ครั้งแรกที่ได้พิกัด → บินไปที่ตำแหน่งตัวเอง (หมุดมักอยู่คนละที่กับ default ยะลา)
        if (!didFlyRef.current) { didFlyRef.current = true; flyTo(lat, lng) }
        const now = Date.now()
        if (now - lastSentRef.current < SHARE_MIN_MS) return
        lastSentRef.current = now
        shareLocation({ lat, lng, status: shareStatusRef.current })
      },
      (e) => { setErr(`แชร์ตำแหน่งไม่ได้ (${e.message || 'permission/timeout'}) — เปิด GPS และอนุญาตสิทธิ์ตำแหน่ง`); setSharing(false); setAcquiringFix(false) },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    )
    watchRef.current = id
    return () => { navigator.geolocation.clearWatch(id); watchRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, shareLocation])

  // ออกจากหน้า/แผนที่ขณะแชร์/วาดอยู่ → เก็บหมุด + ล้าง draft สดของตัวเอง
  useEffect(() => () => {
    if (sharingRef.current) stopSharing()
    if (drawingRef.current) clearZoneDraft()
  }, [stopSharing, clearZoneDraft])

  // วาดหมุดใหม่ทุกครั้งที่คำขอ/ตำแหน่งทีมเปลี่ยน (รวมถึง tick เวลาเพื่อจางหมุดค้าง)
  useEffect(() => {
    const L = window.L
    const map = mapInstance.current
    const layer = layerRef.current
    if (!L || !map || !layer) return
    layer.clearLayers()

    openReqs.forEach((r) => {
      const selectedIndex = selectedMultiIds.indexOf(r.id)
      const optimizedIndex = multiOrderIds.indexOf(r.id)

      const orderNo =
        optimizedIndex >= 0
          ? optimizedIndex + 1
          : selectedIndex >= 0
            ? selectedIndex + 1
            : null

      const icon =
        multiMode || orderNo
          ? multiPinIcon(L, reqColor(r), orderNo)
          : pinIcon(L, reqColor(r))

      L.marker([r.pickupLat, r.pickupLng], { icon })
        .addTo(layer)
        .on('click', () => {
          if (detourMode) {
            setErr('โหมดจุดเลี่ยง: แตะพื้นที่ว่างบนแผนที่เพื่อเพิ่มจุดเลี่ยง')
            return
          }

          if (hazardMode) {
            setErr('โหมดปักจุดอันตราย: แตะพื้นที่ว่างบนแผนที่เพื่อปักจุด')
            return
          }

          if (multiMode) {
            if (r.status !== 'pending' || r.owner) {
              setErr('เลือกได้เฉพาะหมุดที่ยังรอรับและยังไม่มีทีมรับเรื่อง')
              return
            }

            toggleMultiReq(r.id)
            return
          }

          setSelectedReqId(r.id)
        })
        .bindTooltip(`#${r.id} · ${r.people} คน${r.hasPatient ? ' · ผู้ป่วย' : ''}`, {
          direction: 'top',
          offset: [0, -38],
        })
    })

    hazards.forEach((h) => {
      L.marker([h.lat, h.lng], {
        icon: hazardIcon(L, h.type),
        zIndexOffset: 700,
      })
        .addTo(layer)
        .bindTooltip(`${HAZARD_MAP[h.type]?.emoji || '⚠️'} ${h.label || 'จุดอันตราย'}`, {
          direction: 'top',
          offset: [0, -10],
        })
    })

    hazardLines.forEach((h) => {
      const latlngs = h.points.map((p) => [p.lat, p.lng])
      L.polyline(latlngs, {
        color: h.type === 'no_go' ? '#DC2626' : '#F97316',
        weight: 6,
        opacity: 0.85,
        dashArray: h.type === 'no_go' ? null : '10 6',
      })
        .addTo(layer)
        .bindTooltip(`${HAZARD_MAP[h.type]?.emoji || '⚠️'} ${h.label || 'แนวอันตราย'}`, {
          sticky: true,
        })

      h.points.forEach((p, i) => {
        L.circleMarker([p.lat, p.lng], {
          radius: 4,
          color: '#fff',
          weight: 1,
          fillColor: h.type === 'no_go' ? '#DC2626' : '#F97316',
          fillOpacity: 1,
        })
          .addTo(layer)
          .bindTooltip(`${HAZARD_MAP[h.type]?.emoji || '⚠️'} ${h.label || 'แนวอันตราย'} · จุด ${i + 1}`, {
            direction: 'top',
          })
      })
    })

    if (hazardMode && hazardShape === 'line' && hazardLineDraft.length > 0) {
      const color = '#F97316'
      const latlngs = hazardLineDraft.map((p) => [p.lat, p.lng])

      if (latlngs.length >= 2) {
        L.polyline(latlngs, {
          color,
          weight: 5,
          opacity: 0.75,
          dashArray: '5 8',
        }).addTo(layer)
      }

      hazardLineDraft.forEach((p, i) => {
        L.marker([p.lat, p.lng], {
          icon: cornerIcon(L, color, i + 1),
          zIndexOffset: 800,
        }).addTo(layer)
      })
    }

    manualDetours.forEach((d, i) => {
      L.marker([d.lat, d.lng], {
        icon: detourIcon(L, i + 1),
        zIndexOffset: 850,
      })
        .addTo(layer)
        .bindTooltip(`➕ ${d.label || 'จุดเลี่ยง'} · ระบบจะพยายามบังคับ route ผ่านจุดนี้`, {
          direction: 'top',
          offset: [0, -10],
        })
    })

    // หมุดตำแหน่งสดของแต่ละทีม พ่วงสถานะเรือ/รถ (เห็นกันทุกทีม)
    teamLocations.forEach((t) => {
      const mine = t.userId === user?.id
      const stale = Date.now() - t.updatedAt > STALE_MS
      const label = t.teamName || 'ทีมกู้ภัย'
      const statusTxt = t.status && t.status !== 'ok' ? ' · ' + markerStatusLabel(t.status) : ''
      L.marker([t.lat, t.lng], { icon: teamLiveIcon(L, teamColor(t.userId), label, stale, mine, t.status), zIndexOffset: 500 })
        .addTo(layer)
        .bindTooltip(`${label}${mine ? ' (คุณ)' : ''}${statusTxt} · ${stale ? 'สัญญาณหลุด/ออฟไลน์' : 'อัปเดต ' + agoText(t.updatedAt)}`, { direction: 'top', offset: [0, -10] })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, teamLocations, nowTick, multiMode, selectedMultiIds, multiOrderIds, hazards, hazardLines, hazardLineDraft, hazardMode, hazardShape, manualDetours, detourMode])

  // วาดโซนทีมที่บันทึกแล้ว (ของตัวเองทึบ/มีเส้นเต็ม · ทีมอื่นจางกว่า/เส้นประ)
  useEffect(() => {
    const L = window.L
    const map = mapInstance.current
    const layer = zoneLayerRef.current
    if (!L || !map || !layer) return
    layer.clearLayers()
    teamZones.forEach((z) => {
      if (!z.points || z.points.length < 3) return
      const mine = z.userId === user?.id
      const color = teamColor(z.userId)
      const latlngs = z.points.map((p) => [p.lat, p.lng])
      L.polygon(latlngs, { color, weight: 2, fillColor: color, fillOpacity: mine ? 0.2 : 0.1, dashArray: mine ? null : '5 5' })
        .addTo(layer)
        .bindTooltip(`โซน ${z.teamName || 'ทีมกู้ภัย'}${mine ? ' (คุณ)' : ''}`, { sticky: true })
    })
  }, [teamZones, user?.id])

  // วาดร่างโซนระหว่างปักมุม — ทั้งของเราเอง และของทีมอื่นที่กำลังกางสด (broadcast)
  useEffect(() => {
    const L = window.L
    const map = mapInstance.current
    const layer = draftLayerRef.current
    if (!L || !map || !layer) return
    layer.clearLayers()

    // ร่างของเราเอง (จุดมีเลขกำกับ)
    if (drawingZone && draftPoints.length > 0) {
      const color = teamColor(user?.id)
      const latlngs = draftPoints.map((p) => [p.lat, p.lng])
      if (draftPoints.length >= 3) L.polygon(latlngs, { color, weight: 2, dashArray: '6 4', fillColor: color, fillOpacity: 0.12 }).addTo(layer)
      else if (draftPoints.length === 2) L.polyline(latlngs, { color, weight: 2, dashArray: '6 4' }).addTo(layer)
      draftPoints.forEach((p, i) => L.marker([p.lat, p.lng], { icon: cornerIcon(L, color, i + 1) }).addTo(layer))
    }

    // ร่างสดของทีมอื่น (ตัดอันที่ค้างเกิน 20 วิ กันค้างจากเครื่องที่หลุด)
    zoneDrafts.forEach((d) => {
      if (d.userId === user?.id || !d.points || d.points.length < 2) return
      if (Date.now() - d.ts > 20 * 1000) return
      const color = teamColor(d.userId)
      const latlngs = d.points.map((p) => [p.lat, p.lng])
      const shape = d.points.length >= 3
        ? L.polygon(latlngs, { color, weight: 2, dashArray: '4 6', fillColor: color, fillOpacity: 0.08 })
        : L.polyline(latlngs, { color, weight: 2, dashArray: '4 6' })
      shape.addTo(layer).bindTooltip(`${d.teamName || 'ทีมกู้ภัย'} · กำลังกางโซน…`, { sticky: true })
      d.points.forEach((p) => L.circleMarker([p.lat, p.lng], { radius: 4, color: '#fff', weight: 1, fillColor: color, fillOpacity: 1 }).addTo(layer))
    })
  }, [drawingZone, draftPoints, zoneDrafts, nowTick, user?.id])

  // กระจาย draft ของเราให้ทีมอื่นเห็นสด ระหว่างวาด + heartbeat (กันถูกตัดเพราะค้าง)
  useEffect(() => {
    if (!drawingZone) return
    broadcastZoneDraft(draftPoints)
    const hb = setInterval(() => broadcastZoneDraft(draftPoints), 5 * 1000)
    return () => clearInterval(hb)
  }, [drawingZone, draftPoints, broadcastZoneDraft])

  function flyTo(lat, lng) {
    mapInstance.current?.setView([lat, lng], 15, { animate: true })
  }

  function clearRoute() {
    if (routeLayerRef.current && mapInstance.current) mapInstance.current.removeLayer(routeLayerRef.current)
    routeLayerRef.current = null
    setRoute(null)
  }

  function toggleMultiMode() {
    setErr('')
    setSelectedReqId(null)
    setRoute(null)
    setDrawingZone(false)
    setDraftPoints([])
    setHazardMode(false)
    setHazardLineDraft([])
    clearZoneDraft()

    setMultiMode((prev) => {
      const next = !prev

      if (!next) {
        setSelectedMultiIds([])
        setMultiOrderIds([])
        clearRoute()
      }

      return next
    })
  }

  function toggleMultiReq(id) {
    setErr('')

    setSelectedMultiIds((ids) => {
      if (ids.includes(id)) return ids.filter((x) => x !== id)
      return [...ids, id]
    })

    setMultiOrderIds([])
  }

  function saveHazardLine() {
    setErr('')

    if (hazardLineDraft.length < 2) {
      setErr('ต้องปักอย่างน้อย 2 จุด เพื่อสร้างแนวอันตราย')
      return
    }

    const h = HAZARD_MAP[hazardType] || HAZARD_MAP.blocked

    setHazardLines((items) => [
      ...items,
      {
        id: `HZL-${Date.now()}`,
        type: hazardType,
        label: h.label,
        points: hazardLineDraft.map((p) => ({ ...p })),
      },
    ])

    setHazardLineDraft([])
    setHazardWarnings([])
  }

  function undoHazardLinePoint() {
    setHazardLineDraft((pts) => pts.slice(0, -1))
  }

  function clearHazardLineDraft() {
    setHazardLineDraft([])
  }

  async function ensureMe() {
    if (meMarkerRef.current) return meMarkerRef.current.getLatLng()
    const res = await getUserPosition()
    if (!res.ok) return null
    const L = window.L
    meMarkerRef.current = L.marker([res.lat, res.lng], { icon: meIcon(L) }).addTo(mapInstance.current).bindPopup('ตำแหน่งทีมคุณ')
    return { lat: res.lat, lng: res.lng }
  }

  // นำทางจากตำแหน่งทีม → จุดรับของคำขอ
  async function navigateToReq(r) {
    setRouting(true); setErr('')
    const pos = await ensureMe()
    if (!pos) { setRouting(false); setErr('ต้องระบุตำแหน่งทีมก่อนถึงจะนำทางได้ (เปิด GPS/อนุญาตสิทธิ์)'); return }
    try {
      const L = window.L
      const rt = await getRoute(pos, { lat: r.pickupLat, lng: r.pickupLng })
      clearRoute()
      const line = L.polyline(rt.coordinates, { color: '#1D4ED8', weight: 5, opacity: 0.85 }).addTo(mapInstance.current)
      routeLayerRef.current = line
      mapInstance.current.fitBounds(line.getBounds(), { padding: [50, 50] })
      setRoute({ distanceKm: rt.distanceKm, durationMin: rt.durationMin, toCode: r.id })
    } catch {
      setErr('คำนวณเส้นทางไม่สำเร็จ ลองใหม่อีกครั้ง')
    }
    setRouting(false)
  }

  async function optimizeMultiRoute() {
    setErr('')

    if (selectedMultiReqs.length < 2) {
      setErr('เลือกอย่างน้อย 2 หมุด เพื่อคำนวณเส้นทางหลายจุด')
      return
    }

    setMultiBusy(true)

    try {
      const pos = await ensureMe()

      if (!pos) {
        setErr('ต้องระบุตำแหน่งทีมก่อนถึงจะคำนวณเส้นทางได้')
        setMultiBusy(false)
        return
      }

      const points = [
        { lat: Number(pos.lat), lng: Number(pos.lng) },
        ...selectedMultiReqs.map((r) => ({
          lat: Number(r.pickupLat),
          lng: Number(r.pickupLng),
        })),
      ]

      const HAZARD_THRESHOLD_METERS = 250

      const rt = await getHazardAwareMultiStopRoute(
        points,
        hazards,
        hazardLines,
        {
          thresholdMeters: HAZARD_THRESHOLD_METERS,
          debug: true,
          detourMeters: [300, 500, 800, 1200, 1600],
          manualDetours,
          manualDetourAssignMeters: 1500,
        }
      )

      const warnings = rt.warnings || []

      const routeDebug = {
        generatedAt: new Date().toISOString(),
        mode: 'OSRM road route + hazard-aware reroute + manual detour',
        thresholdMeters: HAZARD_THRESHOLD_METERS,
        selectedRequests: selectedMultiReqs.map((r) => ({
          id: r.id,
          people: r.people,
          pickup: r.pickupLabel,
          lat: r.pickupLat,
          lng: r.pickupLng,
        })),
        hazards,
        hazardLines,
        manualDetours,
        route: {
          distanceKm: rt.distanceKm,
          durationMin: rt.durationMin,
          coordinateCount: rt.coordinates.length,
          orderedPointIndexes: rt.orderedPointIndexes,
        },
        warnings,
        rerouteSegments: rt.rerouteSegments || [],
        routingDebugReport: rt.debugReport || null,
      }
      setLastRouteDebug(routeDebug)

      // debug ซ้ำในระดับ UI เพื่อให้เห็น context ของ request ที่เลือก
      console.group('🧭 Multi-point Route Debug')
      console.log('Mode:', 'OSRM road route + hazard-aware reroute + manual detour')
      console.log('Distance km:', rt.distanceKm)
      console.log('Duration min:', rt.durationMin)
      console.log('Route coordinate count:', rt.coordinates.length)
      console.log('Hazard threshold meters:', HAZARD_THRESHOLD_METERS)
      console.table(
        selectedMultiReqs.map((r) => ({
          id: r.id,
          people: r.people,
          pickup: r.pickupLabel,
          lat: r.pickupLat,
          lng: r.pickupLng,
        }))
      )
      console.table(
        (rt.rerouteSegments || []).map((s) => ({
          segmentIndex: s.segmentIndex,
          mode: s.mode,
          triedCandidates: s.triedCandidates,
          directWarningCount: s.directWarningCount,
          finalWarningCount: s.finalWarningCount,
          chosenReason: s.chosenDetour?.reason || null,
        }))
      )
      console.table(
        manualDetours.map((d) => ({
          id: d.id,
          label: d.label,
          lat: d.lat,
          lng: d.lng,
        }))
      )
      console.table(
        warnings.map((w) => ({
          id: w.id,
          kind: w.hazardKind,
          type: w.type,
          label: w.label,
          distanceMeters: w.distanceMeters,
          routeSegmentIndex: w.segmentIndex,
          hazardSegmentIndex: w.hazardSegmentIndex ?? null,
        }))
      )
      console.groupEnd()

      const orderedReqIds = rt.orderedPointIndexes
        .filter((pointIndex) => pointIndex !== 0)
        .map((pointIndex) => selectedMultiReqs[pointIndex - 1]?.id)
        .filter(Boolean)

      clearRoute()
      setHazardWarnings(warnings)

      const L = window.L
      const didReroute = (rt.rerouteSegments || []).some((s) =>
        s.mode === 'rerouted_improved' || s.mode === 'rerouted_best_effort' || s.mode === 'manual_detour_improved' || s.mode === 'manual_detour_best_effort' || s.mode === 'manual_detour_improved' || s.mode === 'manual_detour_best_effort'
      )

      const line = L.polyline(rt.coordinates, {
        color: warnings.length ? '#F97316' : didReroute ? '#059669' : '#7C3AED',
        weight: 5,
        opacity: 0.9,
        dashArray: warnings.length ? '8 6' : didReroute ? '10 6' : '8 6',
      }).addTo(mapInstance.current)

      routeLayerRef.current = line
      mapInstance.current.fitBounds(line.getBounds(), { padding: [50, 50] })

      setMultiOrderIds(orderedReqIds)

      setRoute({
        distanceKm: rt.distanceKm,
        durationMin: rt.durationMin,
        toCode: `หลายจุด ${orderedReqIds.length} หมุด${(rt.rerouteSegments || []).some((s) => s.mode === 'rerouted_improved' || s.mode === 'rerouted_best_effort' || s.mode === 'manual_detour_improved' || s.mode === 'manual_detour_best_effort' || s.mode === 'manual_detour_improved' || s.mode === 'manual_detour_best_effort') ? ' · หลบ hazard' : ''}`,
      })
    } catch (e) {
      console.error(e)
      setErr('คำนวณเส้นทางหลายหมุดไม่สำเร็จ ลองใหม่อีกครั้ง')
    }

    setMultiBusy(false)
  }

  // รับคิวจากแผนที่ — ถ้ายังไม่ยืนยันให้ยืนยันก่อนแล้วรับเรื่องในจังหวะเดียว (เร็วสำหรับงานสนาม)
  async function claimQueue(r) {
    setErr('')
    if (!r.verified) await verifyRequest(r.id)
    await claimRequest(r.id, teamName)
  }

  // เปิด/ปิดแชร์ตำแหน่งสด (เริ่มที่สถานะ "ปกติ" — เปลี่ยนประเภทได้ระหว่างแชร์)
  function toggleShare() {
    setErr('')
    if (sharing) { setSharing(false); setAcquiringFix(false); stopSharing() }
    else { setShareStatus('ok'); shareStatusRef.current = 'ok'; setSelectedReqId(null); setSharing(true) }
  }

  // เลือกประเภท/สถานะเรือ-รถ ระหว่างแชร์ตำแหน่งสด — กดเลือก ไม่ต้องพิมพ์
  function pickShareStatus(v) {
    setShareStatus(v)
    shareStatusRef.current = v // ให้ตัวฟัง GPS ส่งค่าใหม่ในรอบถัดไป
    updateMyStatus(v)          // อัปเดตหมุดของตัวเองทันที ไม่ต้องรอ GPS
  }

  // ── โซนทีม ──
  function startDrawZone() {
    setErr('')
    setSelectedReqId(null)
    setMultiMode(false)
    setDetourMode(false)
    setSelectedMultiIds([])
    setMultiOrderIds([])
    setHazardMode(false)
    setHazardLineDraft([])
    clearRoute()

    // เริ่มจากโซนเดิม (ถ้ามี) ให้แก้ต่อได้ ไม่งั้นเริ่มเปล่า
    setDraftPoints(myZone ? myZone.points.map((p) => ({ ...p })) : [])
    setDrawingZone(true)
  }
  function cancelDrawZone() { setDrawingZone(false); setDraftPoints([]); clearZoneDraft() }
  function undoDraftPoint() { setDraftPoints((pts) => pts.slice(0, -1)) }
  async function saveCurrentZone() {
    const res = await saveZone(draftPoints)
    if (!res.ok) { setErr(res.error || 'บันทึกโซนไม่สำเร็จ'); return }
    setDrawingZone(false); setDraftPoints([]); clearZoneDraft()
  }

  function downloadRouteDebug() {
    if (!lastRouteDebug) {
      setErr('ยังไม่มีผล debug ให้ดาวน์โหลด กดคำนวณเส้นทางก่อน')
      return
    }

    const text = JSON.stringify(lastRouteDebug, null, 2)
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `route-debug-${Date.now()}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const teamName = user?.teamName || user?.name || 'หน่วยกู้ภัย'

  return (
    <div className="rsc-map-wrap">
      <div className="rsc-map-toolbar">
        <button className={`rsc-btn primary ${sharing && !acquiringFix ? 'on' : ''}`} onClick={toggleShare}>
          {!sharing
            ? '📡 แชร์ตำแหน่งสด'
            : acquiringFix
              ? '⏳ กำลังหาตำแหน่ง…'
              : '🟢 แชร์อยู่ · แตะเพื่อหยุด'}
        </button>
        <button
          className={`rsc-btn tool ${multiMode ? 'on' : ''}`}
          onClick={toggleMultiMode}
        >
          {multiMode ? '🧭 กำลังเลือกหลายหมุด' : '🧭 วางแผนหลายหมุด'}
        </button>
        <button
          className={`rsc-btn tool ${hazardMode ? 'on' : ''}`}
          onClick={() => {
            setErr('')
            setSelectedReqId(null)
            setDrawingZone(false)
            setDraftPoints([])
            setMultiMode(false)
            setDetourMode(false)
            setHazardMode((v) => !v)
          }}
        >
          {hazardMode ? '⚠️ กำลังปักจุดอันตราย' : '⚠️ ปักจุดอันตราย'}
        </button>
        <button
          className={`rsc-btn tool ${detourMode ? 'on' : ''}`}
          onClick={() => {
            setErr('')
            setSelectedReqId(null)
            setDrawingZone(false)
            setDraftPoints([])
            setHazardMode(false)
            setMultiMode(false)
            setDetourMode((v) => !v)
          }}
        >
          {detourMode ? '➕ กำลังปักจุดเลี่ยง' : '➕ เพิ่มจุดเลี่ยง'}
        </button>
        {(hazards.length > 0 || hazardLines.length > 0 || hazardLineDraft.length > 0 || manualDetours.length > 0) && (
          <button
            className="rsc-btn tool danger"
            onClick={() => {
              setHazards([])
              setHazardLines([])
              setHazardLineDraft([])
              setHazardWarnings([])
              setManualDetours([])
              setLastRouteDebug(null)
            }}
          >
            ล้างจุด/แนวอันตราย/จุดเลี่ยง
          </button>
        )}
        <button className={`rsc-btn tool ${drawingZone ? 'on' : ''}`} onClick={() => (drawingZone ? cancelDrawZone() : startDrawZone())}>
          {drawingZone ? '✏️ กำลังวาด · ยกเลิก' : myZone ? '🔺 แก้โซนทีม' : '🔺 กำหนดโซนทีม'}
        </button>
        {!drawingZone && myZone && (
          <button className="rsc-btn tool danger" onClick={clearZone}>🗑 ล้างโซน</button>
        )}
        <div className="rsc-map-legend">
          <span><i style={{ background: '#DC2626' }} /> ผู้ป่วย</span>
          <span><i style={{ background: '#B45309' }} /> รอรับ</span>
          <span><i style={{ background: '#1D4ED8' }} /> กำลังไป</span>
          <span><i style={{ background: '#EAB308', borderRadius: '50%' }} /> ตำแหน่งสดทีม</span>
          <span>⛽ น้ำมันหมด</span>
          <span>🛟 เรือเสีย/ล่ม</span>
          <span>🆘 ขอกำลังเสริม</span>
          <span>🔺 โซนทีม</span>
        </div>
      </div>

      {/* แถบเลือกประเภท/สถานะเรือ-รถ — โผล่ขณะแชร์ตำแหน่งสด กดเลือกได้บนแผนที่เลย (ไม่ต้องเลื่อนจอ) */}
      {sharing && (
        <div className="rsc-map-sharebar">
          <span className="rsc-sharebar-label">สถานะเรือ/รถ:</span>
          <div className="rsc-status-chips">
            {MARKER_STATUS.map((s) => (
              <button type="button" key={s.v}
                className={`rsc-status-chip${shareStatus === s.v ? ' on' : ''}${s.v === 'need_backup' || s.v === 'broken' ? ' danger' : ''}`}
                onClick={() => pickShareStatus(s.v)}>
                {s.emoji} {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {err && <div className="rsc-map-err"><AlertIcon width="14" height="14" /> {err}</div>}

      <div className="rsc-map-stage">
        <div className="rsc-map-mapbox">
          <div ref={mapRef} className="rsc-map-canvas" />

          {route && (
            <div className="rsc-map-route">
              <NavigationIcon width="14" height="14" fill="#1D4ED8" />
              ไป {
                String(route.toCode).startsWith('หลายจุด')
                  ? route.toCode
                  : `#${route.toCode}`
              } · {formatDistance(route.distanceKm)} · ~{formatDuration(route.durationMin)}
              <button onClick={clearRoute} aria-label="ล้างเส้นทาง">✕</button>
            </div>
          )}
        </div>

        {(selectedReq || drawingZone || multiMode || hazardMode || detourMode) && (
        <div className="rsc-map-side">

        {detourMode && (
          <div className="rsc-map-card">
            <button
              className="rsc-map-card-x"
              onClick={() => setDetourMode(false)}
              aria-label="ปิด"
            >
              <XIcon width="16" height="16" />
            </button>

            <div className="rsc-map-card-title">➕ จุดเลี่ยงเส้นทาง</div>

            <div className="rsc-map-card-pickup">
              แตะบนแผนที่เพื่อเพิ่มจุดที่ต้องการให้ระบบพยายามอ้อมผ่าน เช่น ซอยที่กู้ภัยรู้ว่าเรือ/รถผ่านได้
            </div>

            <div className="rsc-map-card-pickup">
              ปักแล้ว {manualDetours.length} จุด
            </div>

            {manualDetours.length > 0 && (
              <div className="rsc-multi-plan">
                <div className="rsc-multi-plan-title">จุดเลี่ยงที่เลือก</div>
                <ol>
                  {manualDetours.map((d) => (
                    <li key={d.id}>
                      <strong>{d.label}</strong> · {Number(d.lat).toFixed(5)}, {Number(d.lng).toFixed(5)}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="rsc-map-card-actions">
              <button
                className="rsc-btn ghost"
                onClick={() => {
                  setManualDetours((items) => items.slice(0, -1))
                  setLastRouteDebug(null)
                }}
                disabled={!manualDetours.length}
              >
                ลบจุดล่าสุด
              </button>
              <button
                className="rsc-btn ghost"
                onClick={() => {
                  setManualDetours([])
                  setLastRouteDebug(null)
                }}
                disabled={!manualDetours.length}
              >
                ล้างจุดเลี่ยง
              </button>
            </div>
          </div>
        )}

        {hazardMode && (
          <div className="rsc-map-card">
            <button
              className="rsc-map-card-x"
              onClick={() => setHazardMode(false)}
              aria-label="ปิด"
            >
              <XIcon width="16" height="16" />
            </button>

            <div className="rsc-map-card-title">⚠️ ปักจุดอันตราย</div>

            <div className="rsc-map-card-pickup">
              เลือกประเภท แล้วเลือกว่าจะปักเป็นจุด หรือวาดเป็นแนวอันตราย
            </div>

            <div className="rsc-status-chips">
              <button
                type="button"
                className={`rsc-status-chip${hazardShape === 'point' ? ' on' : ''}`}
                onClick={() => setHazardShape('point')}
              >
                📍 จุดอันตราย
              </button>
              <button
                type="button"
                className={`rsc-status-chip${hazardShape === 'line' ? ' on' : ''} danger`}
                onClick={() => setHazardShape('line')}
              >
                ⛔ แนวอันตราย
              </button>
            </div>

            <div className="rsc-status-chips">
              {HAZARD_TYPES.map((h) => (
                <button
                  type="button"
                  key={h.v}
                  className={`rsc-status-chip${hazardType === h.v ? ' on' : ''}${h.v === 'no_go' ? ' danger' : ''}`}
                  onClick={() => setHazardType(h.v)}
                >
                  {h.emoji} {h.label}
                </button>
              ))}
            </div>

            {hazardShape === 'point' && (
              <div className="rsc-map-card-pickup">
                โหมดจุด: แตะบนแผนที่เพื่อปักจุดอันตราย · ปักแล้ว {hazards.length} จุด
              </div>
            )}

            {hazardShape === 'line' && (
              <>
                <div className="rsc-map-card-pickup">
                  โหมดแนว: แตะบนแผนที่อย่างน้อย 2 จุด แล้วกดบันทึกแนวอันตราย
                  <br />ร่างอยู่ {hazardLineDraft.length} จุด · บันทึกแล้ว {hazardLines.length} แนว
                </div>

                <div className="rsc-map-card-actions">
                  <button
                    className="rsc-btn primary"
                    onClick={saveHazardLine}
                    disabled={hazardLineDraft.length < 2}
                  >
                    บันทึกแนวอันตราย
                  </button>
                  <button
                    className="rsc-btn ghost"
                    onClick={undoHazardLinePoint}
                    disabled={!hazardLineDraft.length}
                  >
                    ถอยจุดล่าสุด
                  </button>
                  <button
                    className="rsc-btn ghost"
                    onClick={clearHazardLineDraft}
                    disabled={!hazardLineDraft.length}
                  >
                    ล้างร่างแนว
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* การ์ดจัดการคำขอที่เลือก */}
        {multiMode && (
          <div className="rsc-map-card">
            <button
              className="rsc-map-card-x"
              onClick={toggleMultiMode}
              aria-label="ปิด"
            >
              <XIcon width="16" height="16" />
            </button>

            <div className="rsc-map-card-title">🧭 วางแผนรับหลายหมุด</div>

            <div className="rsc-map-card-pickup">
              แตะหมุดที่ยังรอรับบนแผนที่ เพื่อเลือกหลายจุด แล้วกดคำนวณเส้นทาง
            </div>

            <div className="rsc-detail">
              <div>
                <span>เลือกแล้ว</span>
                <strong>{selectedMultiReqs.length} หมุด</strong>
              </div>
              <div>
                <span>จำนวนคนรวม</span>
                <strong>{selectedMultiPeople} คน</strong>
              </div>
            </div>

            {hazardWarnings.length > 0 && (
              <div className="rsc-hazard-warn">
                <strong>⚠️ เส้นทางผ่านใกล้จุดอันตราย {hazardWarnings.length} จุด</strong>
                <ul>
                  {hazardWarnings.map((h) => (
                    <li key={`${h.hazardKind}-${h.id}`}>
                      {h.hazardKind === 'line' ? '⛔ แนวอันตราย' : '⚠️ จุดอันตราย'} · {HAZARD_MAP[h.type]?.emoji || '⚠️'} {h.label} · ใกล้ประมาณ {h.distanceMeters} ม.
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {multiOrderIds.length > 0 && hazardWarnings.length === 0 && (hazards.length > 0 || hazardLines.length > 0) && (
              <div className="rsc-hazard-ok">
                ✅ ตรวจสอบจุด/แนวอันตรายแล้ว ไม่พบในระยะเตือน 250 ม.
              </div>
            )}

            {multiOrderIds.length > 0 && (
              <div className="rsc-multi-plan">
                <div className="rsc-multi-plan-title">ลำดับที่ระบบแนะนำ</div>
                <ol>
                  {multiOrderIds.map((id) => {
                    const r = requests.find((x) => x.id === id)
                    if (!r) return null

                    return (
                      <li key={id}>
                        <strong>#{r.id}</strong> · {r.people} คน · {r.pickupLabel}
                        {r.hasPatient ? ' · ผู้ป่วย' : ''}
                        {r.vulnerable ? ` · ${r.vulnerable}` : ''}
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}

            <div className="rsc-map-card-actions">
              <button
                className="rsc-btn primary"
                onClick={optimizeMultiRoute}
                disabled={multiBusy || selectedMultiReqs.length < 2}
              >
                <NavigationIcon width="13" height="13" fill="#fff" />
                {multiBusy ? 'กำลังคำนวณ…' : 'คำนวณเส้นทางที่เหมาะสุด'}
              </button>

              <button
                className="rsc-btn ghost"
                onClick={downloadRouteDebug}
                disabled={!lastRouteDebug}
              >
                ดาวน์โหลด debug JSON
              </button>

              <button
                className="rsc-btn ghost"
                onClick={() => {
                  setSelectedMultiIds([])
                  setMultiOrderIds([])
                  setHazardWarnings([])
                  clearRoute()
                }}
              >
                ล้างหมุด
              </button>
            </div>
          </div>
        )}
        {selectedReq && (
          <div className="rsc-map-card">
            <button className="rsc-map-card-x" onClick={() => setSelectedReqId(null)} aria-label="ปิด"><XIcon width="16" height="16" /></button>
            <div className="rsc-map-card-title">#{selectedReq.id} · {selectedReq.zone}</div>
            <div className="rsc-map-card-meta">
              <span><UsersIcon width="13" height="13" /> {selectedReq.people} คน</span>
              {selectedReq.hasPatient && <span className="rsc-tag patient"><MedicalIcon width="12" height="12" /> ผู้ป่วย</span>}
              {selectedReq.vulnerable && <span className="rsc-tag vuln"><AlertIcon width="12" height="12" /> {selectedReq.vulnerable}</span>}
              {!selectedReq.verified && <span className="rsc-unverified">ยังไม่ยืนยัน</span>}
            </div>
            <div className="rsc-map-card-pickup"><MapPinIcon width="13" height="13" /> {selectedReq.pickupLabel}</div>
            {selectedReq.note && (
              <div className="rsc-map-card-pickup">📝 {selectedReq.note}</div>
            )}
            {selectedReq.reportedBy && (
              <div className="rsc-map-card-pickup">👤 {selectedReq.reportedBy}</div>
            )}
            {selectedReq.phone && (
              <div className="rsc-map-card-pickup">📞 <a href={`tel:${selectedReq.phone}`} style={{ color: 'inherit', fontWeight: 600 }}>{selectedReq.phone}</a></div>
            )}
            {shelterById(selectedReq.targetShelterId) && (
              <div className="rsc-map-card-to">ส่งไป {shelterById(selectedReq.targetShelterId).name}</div>
            )}
            {selectedReq.owner && <div className="rsc-map-card-owner">รับโดยทีม {selectedReq.owner}</div>}

            <div className="rsc-map-card-actions">
              <button className="rsc-btn nav" onClick={() => navigateToReq(selectedReq)} disabled={routing}>
                <NavigationIcon width="13" height="13" /> {routing ? 'กำลังหาเส้นทาง…' : 'นำทาง'}
              </button>
              {selectedReq.status === 'pending' && !selectedReq.owner && (
                <button className="rsc-btn claim" onClick={() => claimQueue(selectedReq)}>
                  <CheckIcon width="13" height="13" /> รับคิว
                </button>
              )}
              {selectedReq.status === 'pending' && selectedReq.owner && (
                <button className="rsc-btn primary" onClick={() => markEnroute(selectedReq.id, teamName)}>
                  <NavigationIcon width="13" height="13" fill="#fff" /> ออกเดินทาง
                </button>
              )}
              {selectedReq.status === 'assigned' && (
                <button className="rsc-btn done" onClick={() => markPickedUp(selectedReq.id)}>
                  <CheckIcon width="13" height="13" /> รับเข้าศูนย์แล้ว
                </button>
              )}
            </div>
          </div>
        )}

        {/* แผงวาดโซนทีม */}
        {drawingZone && (
          <div className="rsc-map-card rsc-pinform">
            <button className="rsc-map-card-x" onClick={cancelDrawZone} aria-label="ปิด"><XIcon width="16" height="16" /></button>
            <div className="rsc-map-card-title">🔺 กำหนดโซนทีม</div>
            <div className="rsc-map-card-pickup">แตะแผนที่เพื่อปักมุมขอบเขต (3–4 จุด) · ปักแล้ว {draftPoints.length}/4</div>
            <div className="rsc-map-card-actions">
              <button className="rsc-btn primary" onClick={saveCurrentZone} disabled={draftPoints.length < 3}>บันทึกโซน</button>
              <button className="rsc-btn ghost" onClick={undoDraftPoint} disabled={!draftPoints.length}>ถอยจุดล่าสุด</button>
              <button className="rsc-btn ghost" onClick={cancelDrawZone}>ยกเลิก</button>
            </div>
          </div>
        )}

        </div>
        )}
      </div>
    </div>
  )
}
