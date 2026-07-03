function Icon({ children, width = 16, height = 16, fill = 'currentColor', ...props }) {
  return <svg width={width} height={height} viewBox="0 0 24 24" fill={fill} aria-hidden="true" {...props}>{children}</svg>
}

export function UsersIcon(props) { return <Icon {...props}><path d="M16 11c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3ZM8 11c1.66 0 3-1.34 3-3S9.66 5 8 5 5 6.34 5 8s1.34 3 3 3Zm8 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5ZM8 13c-.31 0-.66.02-1.03.05C4.77 13.3 1 14.4 1 16.5V19h6v-2.5c0-1.07.43-2.02 1.2-2.8A5.2 5.2 0 0 0 8 13Z" /></Icon> }
export function MedicalIcon(props) { return <Icon {...props}><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2Zm-2 11h-3v3h-4v-3H7v-4h3V7h4v3h3v4Z" /></Icon> }
export function AlertIcon(props) { return <Icon {...props}><path d="M1 21h22L12 2 1 21Zm12-3h-2v-2h2v2Zm0-4h-2v-4h2v4Z" /></Icon> }
export function MapPinIcon(props) { return <Icon {...props}><path d="M12 2C8.14 2 5 5.14 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.86-3.14-7-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5Z" /></Icon> }
export function NavigationIcon(props) { return <Icon {...props}><path d="M12 2 3 21l9-4 9 4-9-19Z" /></Icon> }
export function CheckIcon(props) { return <Icon {...props}><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z" /></Icon> }
export function XIcon(props) { return <Icon {...props}><path d="M18.3 5.71 12 12l6.3 6.29-1.41 1.41L10.59 13.41 4.29 19.71 2.88 18.3 9.17 12 2.88 5.71 4.29 4.29l6.3 6.3 6.29-6.3 1.42 1.42Z" /></Icon> }
