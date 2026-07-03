import { createContext, useContext, useState, useCallback } from 'react'

const RescueContext = createContext(null)

const now = Date.now()

const initialRequests = [
  {
    id: 'R-1043', status: 'pending', verified: true, owner: null, zone: 'โซนเหนือ',
    people: 4, hasPatient: true, vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'ชุมชนบ้านร่ม ซ.5', pickupLat: 6.5712, pickupLng: 101.2934,
    note: 'น้ำท่วมสูง มีผู้ป่วย', reportedBy: 'ยะห์ยา', phone: '0810000011', targetShelterId: 1,
  },
  {
    id: 'R-1041', status: 'pending', verified: false, owner: null, zone: 'โซนกลาง',
    people: 2, hasPatient: false, vulnerable: 'เด็กเล็ก',
    pickupLabel: 'หลังตลาดเก่า ถ.รวมมิตร', pickupLat: 6.5402, pickupLng: 101.2789,
    note: 'มีเด็กเล็ก', reportedBy: 'สุไรดา', phone: '0810000022', targetShelterId: 2,
  },
  {
    id: 'R-1038', status: 'pending', verified: true, owner: null, zone: 'โซนใต้',
    people: 6, hasPatient: true, vulnerable: null,
    pickupLabel: 'หมู่บ้านสันติสุข ใกล้สะพานข้ามคลอง', pickupLat: 6.5251, pickupLng: 101.2842,
    note: 'ทางเข้าซอยแคบ', reportedBy: 'อับดุล', phone: '0810000033', targetShelterId: 4,
  },
  {
    id: 'R-1035', status: 'pending', verified: true, owner: null, zone: 'โซนเหนือ',
    people: 3, hasPatient: false, vulnerable: null,
    pickupLabel: 'แฟลตการเคหะ อาคาร C', pickupLat: 6.5668, pickupLng: 101.2951,
    note: '', reportedBy: 'นภา', phone: '0810000044', targetShelterId: 6,
  },
  {
    id: 'R-1032', status: 'pending', verified: true, owner: null, zone: 'โซนกลาง',
    people: 5, hasPatient: false, vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'โรงเรียนเทศบาล 3', pickupLat: 6.5456, pickupLng: 101.2896,
    note: 'รอหน้าอาคารเรียน', reportedBy: 'ฟาตีมะห์', phone: '0810000077', targetShelterId: 3,
  },
  {
    id: 'R-1029', status: 'assigned', verified: true, owner: 'ทีมอื่น', zone: 'โซนใต้',
    people: 2, hasPatient: false, vulnerable: null,
    pickupLabel: 'ปั๊มน้ำมันทางใต้', pickupLat: 6.5219, pickupLng: 101.2810,
    note: 'มีทีมรับแล้ว ใช้ทดสอบว่าเลือกไม่ได้', reportedBy: 'ดารุณี', phone: '0810000066', targetShelterId: 4,
  },
  {
    id: 'R-1050',
    people: 4,
    hasPatient: false,
    vulnerable: 'เด็กเล็ก',
    pickupLabel: 'ชุมชนริมคลอง ถ.สิโรรส',
    pickupLat: 6.5579,
    pickupLng: 101.2868,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'น้ำเริ่มสูง ต้องการอพยพก่อนค่ำ',
    reportedBy: 'อาสาชุมชน',
    phone: '0810001050',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1051',
    people: 6,
    hasPatient: true,
    vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'บ้านใกล้สะพานดำ',
    pickupLat: 6.5624,
    pickupLng: 101.2799,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีผู้สูงอายุเดินช้า 1 คน',
    reportedBy: 'ญาติผู้ประสบภัย',
    phone: '0810001051',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1052',
    people: 3,
    hasPatient: false,
    vulnerable: '',
    pickupLabel: 'ซอยหลังตลาดเก่า',
    pickupLat: 6.5409,
    pickupLng: 101.2776,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'น้ำท่วมหน้าบ้าน เรือเล็กเข้าได้',
    reportedBy: 'ผู้แจ้งเหตุ',
    phone: '0810001052',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1053',
    people: 8,
    hasPatient: false,
    vulnerable: 'เด็กเล็ก',
    pickupLabel: 'ชุมชนหลังโรงเรียนเทศบาล',
    pickupLat: 6.5487,
    pickupLng: 101.2921,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีเด็กเล็กหลายคน ต้องการย้ายไปศูนย์พักพิง',
    reportedBy: 'ครูอาสา',
    phone: '0810001053',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1054',
    people: 2,
    hasPatient: true,
    vulnerable: 'ผู้ป่วยติดเตียง',
    pickupLabel: 'บ้านริมคลอง ใกล้ถนนรวมมิตร',
    pickupLat: 6.5368,
    pickupLng: 101.2837,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีผู้ป่วยติดเตียง ต้องใช้เปลช่วยเคลื่อนย้าย',
    reportedBy: 'อสม.',
    phone: '0810001054',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1055',
    people: 5,
    hasPatient: false,
    vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'ชุมชนหน้าสถานีรถไฟยะลา',
    pickupLat: 6.5441,
    pickupLng: 101.2802,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'น้ำท่วมทางเข้าออก ต้องใช้เรือรับ',
    reportedBy: 'เจ้าหน้าที่ชุมชน',
    phone: '0810001055',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1056',
    people: 7,
    hasPatient: false,
    vulnerable: '',
    pickupLabel: 'บ้านพักหลังศูนย์ราชการ',
    pickupLat: 6.5515,
    pickupLng: 101.3024,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'กลุ่มครอบครัวติดอยู่ชั้นล่าง',
    reportedBy: 'เพื่อนบ้าน',
    phone: '0810001056',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1057',
    people: 1,
    hasPatient: true,
    vulnerable: 'ผู้ป่วย',
    pickupLabel: 'ซอยเล็กใกล้โรงพยาบาลยะลา',
    pickupLat: 6.5556,
    pickupLng: 101.3008,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'ผู้ป่วยต้องไปศูนย์พักพิงที่มีจุดปฐมพยาบาล',
    reportedBy: 'ญาติ',
    phone: '0810001057',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1058',
    people: 4,
    hasPatient: false,
    vulnerable: 'เด็กเล็ก',
    pickupLabel: 'ชุมชนริมแม่น้ำปัตตานี ฝั่งตะวันตก',
    pickupLat: 6.5698,
    pickupLng: 101.2861,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'บ้านอยู่ใกล้แนวน้ำ กระแสน้ำเริ่มแรง',
    reportedBy: 'ผู้นำชุมชน',
    phone: '0810001058',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1059',
    people: 9,
    hasPatient: false,
    vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'หมู่บ้านจัดสรรใกล้ถนน 418',
    pickupLat: 6.5773,
    pickupLng: 101.2957,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีหลายครอบครัวรวมกันรอรับ',
    reportedBy: 'กรรมการหมู่บ้าน',
    phone: '0810001059',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1060',
    people: 3,
    hasPatient: false,
    vulnerable: '',
    pickupLabel: 'ซอยโรงน้ำแข็งเก่า',
    pickupLat: 6.5315,
    pickupLng: 101.2748,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'ต้องการออกจากพื้นที่ก่อนน้ำเพิ่ม',
    reportedBy: 'ผู้ประสบภัย',
    phone: '0810001060',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1061',
    people: 2,
    hasPatient: true,
    vulnerable: 'หญิงตั้งครรภ์',
    pickupLabel: 'บ้านใกล้มัสยิดชุมชนตลาดล่าง',
    pickupLat: 6.5382,
    pickupLng: 101.2699,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'หญิงตั้งครรภ์ 1 คน ต้องการย้ายออก',
    reportedBy: 'ครอบครัว',
    phone: '0810001061',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1062',
    people: 6,
    hasPatient: false,
    vulnerable: 'เด็กเล็ก',
    pickupLabel: 'ชุมชนริมคลองถนนผังเมือง 4',
    pickupLat: 6.5464,
    pickupLng: 101.3051,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีเด็กเล็ก 2 คน น้ำท่วมถึงบันได',
    reportedBy: 'อาสาสมัคร',
    phone: '0810001062',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1063',
    people: 5,
    hasPatient: false,
    vulnerable: '',
    pickupLabel: 'บ้านท้ายซอยใกล้คลองยะลา',
    pickupLat: 6.5279,
    pickupLng: 101.2912,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'ทางเข้าซอยมีสิ่งกีดขวาง ต้องเข้าทางหลังซอย',
    reportedBy: 'เพื่อนบ้าน',
    phone: '0810001063',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1064',
    people: 10,
    hasPatient: false,
    vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'กลุ่มบ้านริมถนนไปสะเตงนอก',
    pickupLat: 6.5892,
    pickupLng: 101.3038,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'กลุ่มใหญ่ มีผู้สูงอายุ 2 คน',
    reportedBy: 'ผู้ใหญ่บ้าน',
    phone: '0810001064',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1065',
    people: 4,
    hasPatient: true,
    vulnerable: 'ผู้ป่วย',
    pickupLabel: 'บ้านพักใกล้วัดเมืองยะลา',
    pickupLat: 6.5502,
    pickupLng: 101.2741,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีผู้ป่วยไข้สูง ต้องการย้ายไปจุดปลอดภัย',
    reportedBy: 'ญาติ',
    phone: '0810001065',
    targetShelterId: 'shelter-1',
  },
  {
    id: 'R-1066',
    people: 3,
    hasPatient: false,
    vulnerable: 'เด็กเล็ก',
    pickupLabel: 'ซอยข้างสนามโรงพิธีช้างเผือก',
    pickupLat: 6.5608,
    pickupLng: 101.3059,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'เด็กเล็กติดอยู่กับผู้ปกครอง',
    reportedBy: 'อาสา',
    phone: '0810001066',
    targetShelterId: 'shelter-3',
  },
  {
    id: 'R-1067',
    people: 7,
    hasPatient: false,
    vulnerable: '',
    pickupLabel: 'ชุมชนซอยหลังตลาดสด',
    pickupLat: 6.5436,
    pickupLng: 101.2869,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีสัมภาระจำนวนหนึ่ง ต้องใช้เรือใหญ่',
    reportedBy: 'ผู้แจ้งเหตุ',
    phone: '0810001067',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1068',
    people: 2,
    hasPatient: false,
    vulnerable: 'ผู้สูงอายุ',
    pickupLabel: 'บ้านริมทางรถไฟ ฝั่งตะวันตก',
    pickupLat: 6.5337,
    pickupLng: 101.2664,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'ผู้สูงอายุ 1 คน เดินลำบาก',
    reportedBy: 'เพื่อนบ้าน',
    phone: '0810001068',
    targetShelterId: 'shelter-2',
  },
  {
    id: 'R-1069',
    people: 6,
    hasPatient: true,
    vulnerable: 'ผู้ป่วยติดเตียง',
    pickupLabel: 'บ้านใกล้คลองสะเตง',
    pickupLat: 6.5835,
    pickupLng: 101.2867,
    status: 'pending',
    owner: '',
    verified: true,
    zone: 'ยะลา',
    note: 'มีผู้ป่วยติดเตียงและผู้ดูแล ต้องเข้ารับเป็นลำดับต้น',
    reportedBy: 'อสม.',
    phone: '0810001069',
    targetShelterId: 'shelter-1',
  },
]

export function RescueProvider({ children }) {
  const [requests, setRequests] = useState(initialRequests)
  const [teamLocations, setTeamLocations] = useState([
    { userId: 'demo-team-2', teamName: 'ทีมเรือ 2', lat: 6.5488, lng: 101.2864, status: 'ok', updatedAt: now - 20_000 },
    { userId: 'demo-team-3', teamName: 'ทีมเรือ 3', lat: 6.5322, lng: 101.2751, status: 'need_backup', updatedAt: now - 90_000 },
  ])
  const [teamZones, setTeamZones] = useState([])
  const [zoneDrafts, setZoneDrafts] = useState([])

  const patchReq = useCallback((id, patch) => {
    setRequests((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }, [])

  const verifyRequest = useCallback(async (id) => patchReq(id, { verified: true }), [patchReq])
  const claimRequest = useCallback(async (id, teamName) => patchReq(id, { owner: teamName }), [patchReq])
  const markEnroute = useCallback(async (id, teamName) => patchReq(id, { status: 'assigned', owner: teamName }), [patchReq])
  const markPickedUp = useCallback(async (id) => patchReq(id, { status: 'done' }), [patchReq])

  const shareLocation = useCallback(async ({ lat, lng, status }) => {
    setTeamLocations((list) => {
      const mine = { userId: 'demo-team-1', teamName: 'ทีมกู้ภัยเดโม', lat, lng, status, updatedAt: Date.now() }
      const rest = list.filter((t) => t.userId !== mine.userId)
      return [mine, ...rest]
    })
  }, [])

  const updateMyStatus = useCallback(async (status) => {
    setTeamLocations((list) => list.map((t) => t.userId === 'demo-team-1' ? { ...t, status, updatedAt: Date.now() } : t))
  }, [])

  const stopSharing = useCallback(async () => {
    setTeamLocations((list) => list.filter((t) => t.userId !== 'demo-team-1'))
  }, [])

  const saveZone = useCallback(async (points) => {
    if (!points || points.length < 3) return { ok: false, error: 'ต้องมีอย่างน้อย 3 จุด' }
    setTeamZones([{ userId: 'demo-team-1', teamName: 'ทีมกู้ภัยเดโม', points, updatedAt: Date.now() }])
    return { ok: true }
  }, [])

  const clearZone = useCallback(async () => setTeamZones([]), [])
  const broadcastZoneDraft = useCallback(async (points) => {
    setZoneDrafts(points?.length ? [{ userId: 'demo-team-1', teamName: 'ทีมกู้ภัยเดโม', points, ts: Date.now() }] : [])
  }, [])
  const clearZoneDraft = useCallback(async () => setZoneDrafts([]), [])

  return (
    <RescueContext.Provider value={{
      requests, teamLocations, teamZones, zoneDrafts,
      verifyRequest, claimRequest, markEnroute, markPickedUp,
      shareLocation, updateMyStatus, stopSharing,
      saveZone, clearZone, broadcastZoneDraft, clearZoneDraft,
    }}>
      {children}
    </RescueContext.Provider>
  )
}

export function useRescue() {
  return useContext(RescueContext)
}
