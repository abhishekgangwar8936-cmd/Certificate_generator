export type CertificateIconKey =
  | 'award'
  | 'star'
  | 'shield'
  | 'medal'
  | 'trophy'
  | 'graduation'
  | 'seal'
  | 'check';

export const CERTIFICATE_ICONS: Array<{
  key: CertificateIconKey;
  label: string;
  path: string;
}> = [
  {
    key: 'award',
    label: 'Ribbon Award',
    path: 'M12 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm-3 13.5L7 22l5-2.5L17 22l-2-6.5a7.5 7.5 0 0 1-6 0z',
  },
  {
    key: 'star',
    label: 'Star',
    path: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
  },
  {
    key: 'shield',
    label: 'Verified Shield',
    path: 'M12 2L4 5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5l-8-3zm-1 13.5l-3.5-3.5 1.41-1.41L11 12.67l4.59-4.59L17 9.5l-6 6z',
  },
  {
    key: 'medal',
    label: 'Medal',
    path: 'M7 2h10l-2.2 6.2A6.5 6.5 0 1 1 9.2 8.2L7 2zm5 9a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  },
  {
    key: 'trophy',
    label: 'Trophy',
    path: 'M19 4h-2V2H7v2H5C3.9 4 3 4.9 3 6v2c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H8v2h8v-2h-3v-3.1a5.01 5.01 0 0 0 3.61-2.96C19.08 12.63 21 10.55 21 8V6c0-1.1-.9-2-2-2zM5 8V6h2v4.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V6h2v2z',
  },
  {
    key: 'graduation',
    label: 'Graduation Cap',
    path: 'M12 3L1 9l11 6 9-4.91V17h2V9L12 3zm0 14.18l-6.5-3.55V17c0 2.21 2.91 4 6.5 4s6.5-1.79 6.5-4v-3.37L12 17.18z',
  },
  {
    key: 'seal',
    label: 'Official Seal',
    path: 'M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z',
  },
  {
    key: 'check',
    label: 'Verified Badge',
    path: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1.5 14.5l-4-4 1.41-1.41L10.5 13.67l5.59-5.59L17.5 9.5l-7 7z',
  },
];

export function getCertificateIconPath(key?: string): string {
  return CERTIFICATE_ICONS.find((i) => i.key === key)?.path || CERTIFICATE_ICONS[0].path;
}
