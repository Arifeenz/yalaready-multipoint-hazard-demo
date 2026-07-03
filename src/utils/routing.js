// ───────────────────────────────────────────────
// Routing utilities
// - Road routing: OSRM route/trip สำหรับเส้นทางถนน
// - Boat routing: เส้นทางเรือโดยประมาณ ไม่ยึดถนน
// ───────────────────────────────────────────────

const OSRM_ROUTE_BASE = 'https://router.project-osrm.org/route/v1/driving'
const OSRM_TRIP_BASE = 'https://router.project-osrm.org/trip/v1/driving'

// ───────────────────────────────────────────────
// Road mode: คำนวณเส้นทางจาก from → to ตามถนน
// from/to = { lat, lng }
// คืน { coordinates: [[lat,lng],...], distanceKm, durationMin }
// ───────────────────────────────────────────────
export async function getRoute(from, to) {
  const url =
    `${OSRM_ROUTE_BASE}/${from.lng},${from.lat};${to.lng},${to.lat}` +
    `?overview=full&geometries=geojson`

  const res = await fetch(url)
  if (!res.ok) throw new Error('routing request failed')

  const data = await res.json()

  if (data.code !== 'Ok' || !data.routes || !data.routes.length) {
    throw new Error('no route found')
  }

  const r = data.routes[0]

  return {
    coordinates: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: r.distance / 1000,
    durationMin: r.duration / 60,
  }
}

// ───────────────────────────────────────────────
// Road mode: หลายจุด ให้ OSRM Trip API จัดลำดับตามถนน
// ยังเก็บไว้ เผื่อใช้กับรถกู้ภัย
// ───────────────────────────────────────────────
export async function getOptimizedMultiStopRoute(points) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error('ต้องมีตำแหน่งทีม + หมุดอย่างน้อย 2 จุด')
  }

  validatePoints(points)

  const coords = points
    .map((p) => `${p.lng},${p.lat}`)
    .join(';')

  const url =
    `${OSRM_TRIP_BASE}/${coords}` +
    `?source=first&roundtrip=false&overview=full&geometries=geojson`

  const res = await fetch(url)
  if (!res.ok) throw new Error('optimized routing request failed')

  const data = await res.json()

  if (data.code !== 'Ok' || !data.trips || !data.trips.length) {
    throw new Error('no optimized route found')
  }

  const trip = data.trips[0]

  const orderedPointIndexes = data.waypoints
    .map((wp, originalIndex) => ({
      originalIndex,
      waypointIndex: wp.waypoint_index,
    }))
    .sort((a, b) => a.waypointIndex - b.waypointIndex)
    .map((x) => x.originalIndex)

  return {
    coordinates: trip.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: trip.distance / 1000,
    durationMin: trip.duration / 60,
    orderedPointIndexes,
  }
}

// ───────────────────────────────────────────────
// Boat mode: ระยะทางระหว่างพิกัดแบบเส้นตรงบนผิวโลก
// ใช้ Haversine formula
// คืนระยะทางเป็นกิโลเมตร
// ───────────────────────────────────────────────
export function haversineDistanceKm(a, b) {
  const R = 6371

  const lat1 = toRad(Number(a.lat))
  const lat2 = toRad(Number(b.lat))
  const dLat = toRad(Number(b.lat) - Number(a.lat))
  const dLng = toRad(Number(b.lng) - Number(a.lng))

  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)

  const c = 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))

  return R * c
}

// ───────────────────────────────────────────────
// Boat mode: จัดลำดับหลายหมุดแบบ nearest-neighbor
// ไม่ใช้ถนน ไม่เรียก OSRM
//
// points[0] = ตำแหน่งทีม
// points[1..n] = หมุดที่เลือก
//
// คืน:
// {
//   coordinates: [[lat,lng], ...],
//   distanceKm,
//   durationMin,
//   orderedPointIndexes,
//   mode: 'boat'
// }
//
// หมายเหตุ:
// เส้นที่คืนคือ “แนวเดินเรือโดยประมาณ”
// ไม่ใช่ navigation ที่หลบสิ่งกีดขวางจริง
// ───────────────────────────────────────────────
export function getBoatOptimizedMultiStopRoute(points, options = {}) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error('ต้องมีตำแหน่งทีม + หมุดอย่างน้อย 2 จุด')
  }

  validatePoints(points)

  const speedKmh = Number(options.speedKmh || 12)

  const remaining = points
    .map((_, index) => index)
    .filter((index) => index !== 0)

  const orderedPointIndexes = [0]
  let currentIndex = 0
  let totalDistanceKm = 0

  while (remaining.length > 0) {
    let nearestIndexInRemaining = 0
    let nearestDistance = Infinity

    remaining.forEach((pointIndex, i) => {
      const d = haversineDistanceKm(points[currentIndex], points[pointIndex])

      if (d < nearestDistance) {
        nearestDistance = d
        nearestIndexInRemaining = i
      }
    })

    const nextPointIndex = remaining[nearestIndexInRemaining]

    orderedPointIndexes.push(nextPointIndex)
    totalDistanceKm += nearestDistance
    currentIndex = nextPointIndex

    remaining.splice(nearestIndexInRemaining, 1)
  }

  const coordinates = orderedPointIndexes.map((pointIndex) => [
    Number(points[pointIndex].lat),
    Number(points[pointIndex].lng),
  ])

  return {
    coordinates,
    distanceKm: totalDistanceKm,
    durationMin: (totalDistanceKm / speedKmh) * 60,
    orderedPointIndexes,
    mode: 'boat',
  }
}

// ───────────────────────────────────────────────
// Hazard check:
// ตรวจว่าแนวเส้นเรือผ่านใกล้ hazard จุดไหนไหม
//
// routeCoordinates = [[lat,lng], ...]
// hazards = [{ id, lat, lng, type, label }]
// thresholdMeters = ระยะเตือน เช่น 150 เมตร
// ───────────────────────────────────────────────
export function findHazardsNearBoatRoute(routeCoordinates, hazards, thresholdMeters = 250, debug = false) {
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return []
  if (!Array.isArray(hazards) || hazards.length === 0) return []

  const thresholdKm = thresholdMeters / 1000
  const warnings = []
  const debugRows = []

  hazards.forEach((hazard) => {
    const hazardPoint = {
      lat: Number(hazard.lat),
      lng: Number(hazard.lng),
    }

    let minDistanceKm = Infinity
    let nearestSegmentIndex = 0

    for (let i = 0; i < routeCoordinates.length - 1; i++) {
      const a = {
        lat: routeCoordinates[i][0],
        lng: routeCoordinates[i][1],
      }

      const b = {
        lat: routeCoordinates[i + 1][0],
        lng: routeCoordinates[i + 1][1],
      }

      const d = distancePointToSegmentKm(hazardPoint, a, b)

      if (d < minDistanceKm) {
        minDistanceKm = d
        nearestSegmentIndex = i
      }
    }

    const distanceMeters = Math.round(minDistanceKm * 1000)
    const isWarning = minDistanceKm <= thresholdKm

    debugRows.push({
      hazardId: hazard.id,
      kind: 'point',
      type: hazard.type,
      label: hazard.label,
      lat: Number(hazard.lat).toFixed(6),
      lng: Number(hazard.lng).toFixed(6),
      nearestSegmentIndex,
      distanceMeters,
      thresholdMeters,
      warning: isWarning ? 'YES' : 'NO',
    })

    if (isWarning) {
      warnings.push({
        ...hazard,
        hazardKind: 'point',
        distanceMeters,
        segmentIndex: nearestSegmentIndex,
      })
    }
  })

  if (debug) {
    console.group('⚠️ Hazard point distance check')
    console.log('Route coordinate count:', routeCoordinates.length)
    console.log('Hazard point count:', hazards.length)
    console.log('Threshold meters:', thresholdMeters)
    console.table(debugRows)
    console.groupEnd()
  }

  return warnings.sort((a, b) => a.distanceMeters - b.distanceMeters)
}

// ตรวจว่าเส้นทางผ่านใกล้ hazard line / no-go segment ไหม
// routeCoordinates = [[lat,lng], ...]
// hazardLines = [{ id, type, label, points: [{lat,lng}, ...] }]
export function findHazardLinesNearRoute(routeCoordinates, hazardLines, thresholdMeters = 250, debug = false) {
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) return []
  if (!Array.isArray(hazardLines) || hazardLines.length === 0) return []

  const thresholdKm = thresholdMeters / 1000
  const warnings = []
  const debugRows = []

  hazardLines.forEach((line) => {
    if (!Array.isArray(line.points) || line.points.length < 2) return

    let minDistanceKm = Infinity
    let nearestRouteSegmentIndex = 0
    let nearestHazardSegmentIndex = 0

    for (let i = 0; i < routeCoordinates.length - 1; i++) {
      const routeA = { lat: routeCoordinates[i][0], lng: routeCoordinates[i][1] }
      const routeB = { lat: routeCoordinates[i + 1][0], lng: routeCoordinates[i + 1][1] }

      for (let j = 0; j < line.points.length - 1; j++) {
        const hazardA = line.points[j]
        const hazardB = line.points[j + 1]

        const d = distanceSegmentToSegmentKm(routeA, routeB, hazardA, hazardB)

        if (d < minDistanceKm) {
          minDistanceKm = d
          nearestRouteSegmentIndex = i
          nearestHazardSegmentIndex = j
        }
      }
    }

    const distanceMeters = Math.round(minDistanceKm * 1000)
    const isWarning = minDistanceKm <= thresholdKm

    debugRows.push({
      hazardId: line.id,
      kind: 'line',
      type: line.type,
      label: line.label,
      points: line.points.length,
      nearestRouteSegmentIndex,
      nearestHazardSegmentIndex,
      distanceMeters,
      thresholdMeters,
      warning: isWarning ? 'YES' : 'NO',
    })

    if (isWarning) {
      warnings.push({
        ...line,
        hazardKind: 'line',
        distanceMeters,
        segmentIndex: nearestRouteSegmentIndex,
        hazardSegmentIndex: nearestHazardSegmentIndex,
      })
    }
  })

  if (debug) {
    console.group('⛔ Hazard line distance check')
    console.log('Route coordinate count:', routeCoordinates.length)
    console.log('Hazard line count:', hazardLines.length)
    console.log('Threshold meters:', thresholdMeters)
    console.table(debugRows)
    console.groupEnd()
  }

  return warnings.sort((a, b) => a.distanceMeters - b.distanceMeters)
}



// ───────────────────────────────────────────────
// Hazard-aware road reroute แบบ MVP
// หลักการ:
// 1) ใช้ OSRM Trip หา order หลายหมุดเหมือนเดิม
// 2) แยก route เป็นช่วง ๆ ตาม order
// 3) ถ้าช่วงไหนผ่านใกล้ hazard → ลองสร้าง via point อ้อมซ้าย/ขวา/เหนือ/ใต้
// 4) เลือก candidate ที่เหลือ warning น้อยที่สุด แล้วค่อยเลือกเวลาน้อยที่สุด
//
// หมายเหตุสำคัญ:
// OSRM public API ไม่รองรับการ block ถนนจริง ๆ
// วิธีนี้เป็น heuristic สำหรับ demo: บังคับ route ให้ผ่าน waypoint อ้อม hazard
// ───────────────────────────────────────────────
export async function getHazardAwareMultiStopRoute(points, hazards = [], hazardLines = [], options = {}) {
  if (!Array.isArray(points) || points.length < 3) {
    throw new Error('ต้องมีตำแหน่งทีม + หมุดอย่างน้อย 2 จุด')
  }

  validatePoints(points)

  const thresholdMeters = Number(options.thresholdMeters || 250)
  const debug = Boolean(options.debug)
  const detourMeters = options.detourMeters || [300, 500, 800, 1200, 1600]
  const manualDetours = Array.isArray(options.manualDetours) ? options.manualDetours : []
  const manualDetourAssignMeters = Number(options.manualDetourAssignMeters || 1200)

  // ใช้ OSRM Trip เพื่อหา order ก่อน ยังไม่พยายามหลบ hazard ในขั้นนี้
  const trip = await getOptimizedMultiStopRoute(points)
  const orderedPointIndexes = trip.orderedPointIndexes
  const orderedPoints = orderedPointIndexes.map((index) => points[index])

  const finalCoordinates = []
  let totalDistanceKm = 0
  let totalDurationMin = 0
  const rerouteSegments = []

  for (let i = 0; i < orderedPoints.length - 1; i++) {
    const from = orderedPoints[i]
    const to = orderedPoints[i + 1]

    const directRoute = await getRoute(from, to)
    const directWarnings = collectHazardWarnings(
      directRoute.coordinates,
      hazards,
      hazardLines,
      thresholdMeters,
      false
    )

    const manualDetoursForSegment = manualDetours
      .map((d) => ({ ...d, __routeInfo: distancePointToRouteKm(d, directRoute.coordinates) }))
      .filter((d) => d.__routeInfo.distanceKm * 1000 <= manualDetourAssignMeters)
      .sort((a, b) => a.__routeInfo.segmentIndex - b.__routeInfo.segmentIndex)

    let bestRoute = directRoute
    let bestWarnings = directWarnings
    let bestMeta = {
      segmentIndex: i,
      mode: directWarnings.length ? 'direct_with_warning' : 'direct_clear',
      triedCandidates: 0,
      chosenDetour: null,
      directWarningCount: directWarnings.length,
      finalWarningCount: directWarnings.length,
      manualDetourCount: manualDetoursForSegment.length,
      candidateEvaluations: [],
    }

    if (manualDetoursForSegment.length > 0) {
      try {
        const viaPoints = manualDetoursForSegment.map((d) => ({ lat: d.lat, lng: d.lng }))
        const manualRoute = await getRouteThroughPoints([from, ...viaPoints, to])
        const manualWarnings = collectHazardWarnings(
          manualRoute.coordinates,
          hazards,
          hazardLines,
          thresholdMeters,
          false
        )
        const breakdown = warningBreakdown(manualWarnings)
        const manualRow = {
          idx: 'manual',
          reason: `manual_detour:${manualDetoursForSegment.map((d) => d.id).join('|')}`,
          detourCount: manualDetoursForSegment.length,
          distanceKm: Number(manualRoute.distanceKm.toFixed(3)),
          durationMin: Number(manualRoute.durationMin.toFixed(1)),
          totalWarnings: manualWarnings.length,
          lineWarnings: breakdown.lineCount,
          hardLineWarnings: breakdown.hardLineCount,
          pointWarnings: breakdown.pointCount,
          riskScore: breakdown.riskScore,
          routeScore: routeSafetyScore(manualRoute, manualWarnings) - 5000,
          better: isBetterRoute(manualRoute, manualWarnings, bestRoute, bestWarnings) || manualWarnings.length < bestWarnings.length ? 'YES' : 'NO',
        }

        // Manual detour เป็นคำสั่งจากผู้ใช้: ถ้าลด hazard ได้ หรือ safety score ดีกว่า ให้เลือกทันที
        if (manualWarnings.length < bestWarnings.length || routeSafetyScore(manualRoute, manualWarnings) < routeSafetyScore(bestRoute, bestWarnings)) {
          bestRoute = manualRoute
          bestWarnings = manualWarnings
          bestMeta = {
            ...bestMeta,
            mode: manualWarnings.length < directWarnings.length ? 'manual_detour_improved' : 'manual_detour_best_effort',
            chosenDetour: {
              lat: viaPoints[0]?.lat ?? null,
              lng: viaPoints[0]?.lng ?? null,
              reason: manualRow.reason,
              manualDetourIds: manualDetoursForSegment.map((d) => d.id),
            },
            finalWarningCount: manualWarnings.length,
          }
        }
        bestMeta.candidateEvaluations = [...(bestMeta.candidateEvaluations || []), manualRow]
      } catch (e) {
        bestMeta.candidateEvaluations = [
          ...(bestMeta.candidateEvaluations || []),
          { idx: 'manual', reason: 'manual_detour_failed', error: e?.message || String(e) },
        ]
        if (debug) console.warn('manual detour route failed', manualDetoursForSegment, e)
      }
    }

    if (directWarnings.length > 0) {
      const candidates = buildDetourCandidates(from, to, directWarnings, detourMeters)
      bestMeta.triedCandidates = candidates.length

      const candidateDebugRows = []

      if (debug) {
        console.group(`🧪 Reroute candidates for segment ${i}`)
        console.log('from:', from)
        console.log('to:', to)
        console.log('direct warnings:', directWarnings.map((w) => ({ id: w.id, kind: w.hazardKind, distanceMeters: w.distanceMeters })))
        console.table(candidates.map((c, idx) => ({ idx, lat: c.lat, lng: c.lng, reason: c.reason, offsetMeters: c.offsetMeters })))
      }

      for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
        const candidate = candidates[candidateIndex]
        try {
          const candidateRoute = await getRouteThroughPoints([from, candidate, to])
          const candidateWarnings = collectHazardWarnings(
            candidateRoute.coordinates,
            hazards,
            hazardLines,
            thresholdMeters,
            false
          )

          const better = isBetterRoute(candidateRoute, candidateWarnings, bestRoute, bestWarnings)
          const breakdown = warningBreakdown(candidateWarnings)

          candidateDebugRows.push({
            idx: candidateIndex,
            reason: candidate.reason,
            offsetMeters: candidate.offsetMeters,
            distanceKm: Number(candidateRoute.distanceKm.toFixed(3)),
            durationMin: Number(candidateRoute.durationMin.toFixed(1)),
            totalWarnings: candidateWarnings.length,
            lineWarnings: breakdown.lineCount,
            hardLineWarnings: breakdown.hardLineCount,
            pointWarnings: breakdown.pointCount,
            riskScore: breakdown.riskScore,
            routeScore: routeSafetyScore(candidateRoute, candidateWarnings),
            better: better ? 'YES' : 'NO',
          })

          if (better) {
            bestRoute = candidateRoute
            bestWarnings = candidateWarnings
            bestMeta = {
              ...bestMeta,
              mode: candidateWarnings.length < directWarnings.length ? 'rerouted_improved' : 'rerouted_best_effort',
              chosenDetour: candidate,
              finalWarningCount: candidateWarnings.length,
            }

            // ถ้าหลบหมดแล้ว ไม่ต้องลอง candidate ต่อเยอะ เพื่อลด OSRM call
            if (candidateWarnings.length === 0) break
          }
        } catch (e) {
          candidateDebugRows.push({
            idx: candidateIndex,
            reason: candidate.reason,
            offsetMeters: candidate.offsetMeters,
            error: e?.message || String(e),
          })
          if (debug) console.warn('candidate route failed', candidate, e)
        }
      }

      if (debug) {
        console.log('candidate evaluations:')
        console.table([...(bestMeta.candidateEvaluations || []), ...candidateDebugRows])
        console.log('chosen:', bestMeta.chosenDetour, 'manualDetoursForSegment:', manualDetoursForSegment.map((d) => d.id), 'finalWarningCount:', bestMeta.finalWarningCount)
        console.groupEnd()
      }
    }

    bestMeta.candidateEvaluations = [
      ...(bestMeta.candidateEvaluations || []),
      ...(typeof candidateDebugRows !== 'undefined' ? candidateDebugRows : []),
    ]

    rerouteSegments.push(bestMeta)

    if (finalCoordinates.length === 0) {
      finalCoordinates.push(...bestRoute.coordinates)
    } else {
      finalCoordinates.push(...bestRoute.coordinates.slice(1))
    }

    totalDistanceKm += bestRoute.distanceKm
    totalDurationMin += bestRoute.durationMin
  }

  const finalWarnings = collectHazardWarnings(
    finalCoordinates,
    hazards,
    hazardLines,
    thresholdMeters,
    debug
  )

  if (debug) {
    console.group('🛟 Hazard-aware reroute result')
    console.log('orderedPointIndexes:', orderedPointIndexes)
    console.log('distanceKm:', totalDistanceKm)
    console.log('durationMin:', totalDurationMin)
    console.log('final warning count:', finalWarnings.length)
    console.table(rerouteSegments.map((s) => ({
      segmentIndex: s.segmentIndex,
      mode: s.mode,
      triedCandidates: s.triedCandidates,
      directWarningCount: s.directWarningCount,
      finalWarningCount: s.finalWarningCount,
      manualDetourCount: s.manualDetourCount || 0,
      chosenLat: s.chosenDetour?.lat ?? null,
      chosenLng: s.chosenDetour?.lng ?? null,
      chosenReason: s.chosenDetour?.reason ?? null,
    })))
    console.groupEnd()
  }

  return {
    coordinates: finalCoordinates,
    distanceKm: totalDistanceKm,
    durationMin: totalDurationMin,
    orderedPointIndexes,
    warnings: finalWarnings,
    rerouteSegments,
    debugReport: {
      generatedAt: new Date().toISOString(),
      thresholdMeters,
      detourMeters,
      manualDetourAssignMeters,
      manualDetours,
      orderedPointIndexes,
      distanceKm: totalDistanceKm,
      durationMin: totalDurationMin,
      finalWarningCount: finalWarnings.length,
      warnings: finalWarnings,
      rerouteSegments,
    },
    mode: 'road-hazard-aware',
  }
}

async function getRouteThroughPoints(points) {
  validatePoints(points)

  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';')
  const url =
    `${OSRM_ROUTE_BASE}/${coords}` +
    `?overview=full&geometries=geojson`

  const res = await fetch(url)
  if (!res.ok) throw new Error('routing via point request failed')

  const data = await res.json()

  if (data.code !== 'Ok' || !data.routes || !data.routes.length) {
    throw new Error('no route found through via point')
  }

  const r = data.routes[0]

  return {
    coordinates: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: r.distance / 1000,
    durationMin: r.duration / 60,
  }
}

function collectHazardWarnings(routeCoordinates, hazards, hazardLines, thresholdMeters, debug) {
  const pointWarnings = findHazardsNearBoatRoute(
    routeCoordinates,
    hazards,
    thresholdMeters,
    debug
  )

  const lineWarnings = findHazardLinesNearRoute(
    routeCoordinates,
    hazardLines,
    thresholdMeters,
    debug
  )

  return [...pointWarnings, ...lineWarnings].sort((a, b) => a.distanceMeters - b.distanceMeters)
}

function isBetterRoute(candidateRoute, candidateWarnings, bestRoute, bestWarnings) {
  // v2: ให้ hazard line / no-go หนักกว่าระยะทางมาก
  // เพราะแนวอันตราย เช่น ถนนทั้งเส้นจอดรถขวาง ควรถูกหลบก่อนเลือกเส้นที่สั้น
  return routeSafetyScore(candidateRoute, candidateWarnings) < routeSafetyScore(bestRoute, bestWarnings)
}

function routeSafetyScore(route, warnings) {
  const b = warningBreakdown(warnings)

  // ค่าถ่วงน้ำหนักแบบตั้งใจให้ safety ชนะ distance/time
  // hardLineCount: แนวอันตรายที่ระยะ 0-30 ม. ถือว่า route ทับหรือแทบชนโดยตรง
  return (
    b.hardLineCount * 1_000_000 +
    b.lineCount * 200_000 +
    b.noGoPointCount * 100_000 +
    b.pointCount * 20_000 +
    b.riskScore * 100 +
    Number(route.durationMin || 0)
  )
}

function warningBreakdown(warnings) {
  return warnings.reduce(
    (acc, w) => {
      const distance = Number(w.distanceMeters || 0)
      const nearRisk = Math.max(0, 300 - distance)

      if (w.hazardKind === 'line') {
        acc.lineCount += 1
        if (distance <= 30) acc.hardLineCount += 1
      } else {
        acc.pointCount += 1
        if (w.type === 'no_go') acc.noGoPointCount += 1
      }

      acc.riskScore += nearRisk
      return acc
    },
    { lineCount: 0, hardLineCount: 0, pointCount: 0, noGoPointCount: 0, riskScore: 0 }
  )
}

function warningRiskScore(warnings) {
  return warningBreakdown(warnings).riskScore
}

function buildDetourCandidates(from, to, warnings, detourMeters) {
  const candidates = []
  const seen = new Set()

  // ใช้เฉพาะ warning ใกล้สุด 3 อัน ลดจำนวน API calls
  warnings.slice(0, 3).forEach((w) => {
    const centers = hazardCentersForWarning(w)

    centers.forEach((center) => {
      detourMeters.forEach((meters) => {
        const offsets = [
          { east: meters, north: 0, label: 'east' },
          { east: -meters, north: 0, label: 'west' },
          { east: 0, north: meters, label: 'north' },
          { east: 0, north: -meters, label: 'south' },
          { east: meters, north: meters, label: 'north-east' },
          { east: -meters, north: meters, label: 'north-west' },
          { east: meters, north: -meters, label: 'south-east' },
          { east: -meters, north: -meters, label: 'south-west' },
        ]

        offsets.forEach((o) => {
          const p = offsetPointMeters(center, o.east, o.north)
          const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`
          if (seen.has(key)) return
          seen.add(key)

          candidates.push({
            ...p,
            reason: `${w.hazardKind || 'hazard'}:${w.id}:${o.label}`,
            offsetMeters: meters,
          })
        })
      })
    })
  })

  // จำกัดไม่ให้ยิง OSRM หนักเกินไป
  return candidates.slice(0, 96)
}

function hazardCentersForWarning(w) {
  if (w.hazardKind === 'line' && Array.isArray(w.points) && w.points.length >= 2) {
    const i = Math.max(0, Math.min(w.hazardSegmentIndex || 0, w.points.length - 2))
    const a = w.points[i]
    const b = w.points[i + 1]

    const segmentMid = {
      lat: (Number(a.lat) + Number(b.lat)) / 2,
      lng: (Number(a.lng) + Number(b.lng)) / 2,
    }

    const lineCenter = w.points.reduce(
      (acc, p) => ({ lat: acc.lat + Number(p.lat), lng: acc.lng + Number(p.lng) }),
      { lat: 0, lng: 0 }
    )
    lineCenter.lat /= w.points.length
    lineCenter.lng /= w.points.length

    // ใช้หลาย center เพื่อแก้กรณีแนวอันตรายยาว: midpoint อย่างเดียวอาจพา OSRM snap กลับถนนเดิม
    return [segmentMid, { lat: Number(a.lat), lng: Number(a.lng) }, { lat: Number(b.lat), lng: Number(b.lng) }, lineCenter]
  }

  return [
    {
      lat: Number(w.lat),
      lng: Number(w.lng),
    },
  ]
}

function offsetPointMeters(point, eastMeters, northMeters) {
  const lat = Number(point.lat)
  const lng = Number(point.lng)

  const dLat = northMeters / 111320
  const dLng = eastMeters / (111320 * Math.cos(toRad(lat)))

  return {
    lat: lat + dLat,
    lng: lng + dLng,
  }
}


function distancePointToRouteKm(point, routeCoordinates) {
  let minDistanceKm = Infinity
  let nearestSegmentIndex = 0

  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) {
    return { distanceKm: Infinity, segmentIndex: 0 }
  }

  for (let i = 0; i < routeCoordinates.length - 1; i++) {
    const a = { lat: routeCoordinates[i][0], lng: routeCoordinates[i][1] }
    const b = { lat: routeCoordinates[i + 1][0], lng: routeCoordinates[i + 1][1] }
    const d = distancePointToSegmentKm(point, a, b)

    if (d < minDistanceKm) {
      minDistanceKm = d
      nearestSegmentIndex = i
    }
  }

  return { distanceKm: minDistanceKm, segmentIndex: nearestSegmentIndex }
}

// ───────────────────────────────────────────────
// GPS
// ───────────────────────────────────────────────
export function getUserPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      return resolve({ ok: false, reason: 'unsupported' })
    }

    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          ok: true,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        }),
      (err) => {
        const reason =
          err.code === 1
            ? 'denied'
            : err.code === 3
              ? 'timeout'
              : 'unavailable'

        resolve({ ok: false, reason })
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 30000,
      }
    )
  })
}

// ───────────────────────────────────────────────
// Format helpers
// ───────────────────────────────────────────────
export function formatDuration(min) {
  const m = Math.max(1, Math.round(min))

  if (m < 60) return `${m} นาที`

  const h = Math.floor(m / 60)
  const rem = m % 60

  return rem ? `${h} ชม. ${rem} นาที` : `${h} ชม.`
}

export function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000)} ม.`

  return `${km.toFixed(1)} กม.`
}

// ───────────────────────────────────────────────
// Internal helpers
// ───────────────────────────────────────────────
function toRad(deg) {
  return (deg * Math.PI) / 180
}

function validatePoints(points) {
  for (const p of points) {
    if (
      !p ||
      typeof Number(p.lat) !== 'number' ||
      typeof Number(p.lng) !== 'number' ||
      Number.isNaN(Number(p.lat)) ||
      Number.isNaN(Number(p.lng))
    ) {
      throw new Error('พิกัดไม่ถูกต้อง')
    }
  }
}

// คำนวณระยะจากจุด p ไปยัง segment a-b แบบประมาณบนพื้นที่เล็ก
// ใช้ projection เป็นพิกัดกิโลเมตร เหมาะกับระดับเมือง/อำเภอ
function distancePointToSegmentKm(p, a, b) {
  const lat0 = toRad((Number(a.lat) + Number(b.lat)) / 2)
  const kmPerDegLat = 111.32
  const kmPerDegLng = 111.32 * Math.cos(lat0)

  const px = Number(p.lng) * kmPerDegLng
  const py = Number(p.lat) * kmPerDegLat

  const ax = Number(a.lng) * kmPerDegLng
  const ay = Number(a.lat) * kmPerDegLat

  const bx = Number(b.lng) * kmPerDegLng
  const by = Number(b.lat) * kmPerDegLat

  const dx = bx - ax
  const dy = by - ay

  if (dx === 0 && dy === 0) {
    return Math.sqrt((px - ax) ** 2 + (py - ay) ** 2)
  }

  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))
  )

  const closestX = ax + t * dx
  const closestY = ay + t * dy

  return Math.sqrt((px - closestX) ** 2 + (py - closestY) ** 2)
}

function distanceSegmentToSegmentKm(a, b, c, d) {
  const projected = projectFourPoints(a, b, c, d)
  const [pa, pb, pc, pd] = projected

  if (segmentsIntersect(pa, pb, pc, pd)) return 0

  return Math.min(
    distancePointToSegmentKm(a, c, d),
    distancePointToSegmentKm(b, c, d),
    distancePointToSegmentKm(c, a, b),
    distancePointToSegmentKm(d, a, b)
  )
}

function projectFourPoints(a, b, c, d) {
  const lat0 = toRad(
    (Number(a.lat) + Number(b.lat) + Number(c.lat) + Number(d.lat)) / 4
  )
  const kmPerDegLat = 111.32
  const kmPerDegLng = 111.32 * Math.cos(lat0)

  return [a, b, c, d].map((p) => ({
    x: Number(p.lng) * kmPerDegLng,
    y: Number(p.lat) * kmPerDegLat,
  }))
}

function segmentsIntersect(a, b, c, d) {
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)

  if (o1 !== o2 && o3 !== o4) return true

  return false
}

function orientation(a, b, c) {
  const v = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y)
  if (Math.abs(v) < 1e-9) return 0
  return v > 0 ? 1 : 2
}
