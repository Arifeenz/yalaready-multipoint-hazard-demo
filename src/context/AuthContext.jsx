import { createContext, useContext } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const user = {
    id: 'demo-team-1',
    name: 'ทีมกู้ภัยเดโม',
    teamName: 'ทีมกู้ภัยเดโม',
    role: 'rescue',
  }

  return <AuthContext.Provider value={{ user }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
