import { AuthProvider } from './context/AuthContext.jsx'
import { RescueProvider } from './context/RescueContext.jsx'
import RescueMap from './components/RescueMap.jsx'

export default function App() {
  return (
    <AuthProvider>
      <RescueProvider>
        <div className="demo-page">
          <header className="demo-header">
            <div>
              <h1>YalaReady · Multi-point Pickup Demo</h1>
              <p>Mock local demo สำหรับเทสเลือกหลายหมุดและคำนวณเส้นทางสั้นสุด</p>
            </div>
          </header>
          <main className="demo-main">
            <RescueMap />
          </main>
        </div>
      </RescueProvider>
    </AuthProvider>
  )
}
