import React, { useMemo } from 'react';

export const OTROS_BARRIOS_KEY = 'Otros Barrios Registrados';

// Colores por comuna
export const COMUNA_COLORS: Record<string, string> = {
  'Comuna 1': '#e74c3c', // Rojo
  'Comuna 2': '#e67e22', // Naranja
  'Comuna 3': '#f1c40f', // Amarillo
  'Comuna 4': '#27ae60', // Verde
  'Comuna 5': '#2980b9', // Azul
  'Comuna 6': '#8e44ad', // Morado
  'Zonas Rurales': '#7f8c8d', // Gris
  [OTROS_BARRIOS_KEY]: '#0d9488', // Verde azulado (Barrios sin coordenadas)
};

export function sortComunasKeys(keys: string[]): string[] {
  const priority = (key: string) => {
    if (key === 'Zonas Rurales') return 1;
    if (key === OTROS_BARRIOS_KEY) return 2;
    return 0;
  };
  return [...keys].sort((a, b) => {
    const pa = priority(a);
    const pb = priority(b);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b, undefined, { numeric: true });
  });
}

// Función para normalizar nombres de barrios
export const normalizarNombreBarrio = (nombre: string) => {
  if (!nombre) return '';
  return nombre
    .trim()
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // Eliminar acentos
    .replace(/[^a-z0-9]/g, ''); // Eliminar caracteres especiales
};

// Agrupa los registros por comuna y barrio, separando los barrios registrados manualmente (sin coordenadas) en su propio apartado
export function agruparPorComunaYBarrio(registros: any[], barriosPorComunaEstatico: any[]) {
  const resultado: Record<string, Record<string, number>> = {};
  const barriosOficialesPorComuna: Record<string, string[]> = {};
  
  // 1. Inicializar con todos los barrios oficiales conocidos en 0
  if (Array.isArray(barriosPorComunaEstatico)) {
    barriosPorComunaEstatico.forEach(c => {
      if (c.comuna === 'Zonas Rurales') return;
      resultado[c.comuna] = {};
      barriosOficialesPorComuna[c.comuna] = [];
      
      if (Array.isArray(c.barrios)) {
        c.barrios.forEach((b: any) => {
          resultado[c.comuna][b.nombre] = 0;
          barriosOficialesPorComuna[c.comuna].push(b.nombre);
        });
      }
    });
  }

  // Mapa auxiliar para evitar duplicados por mayúsculas/acentos en Zonas Rurales y Otros Barrios Registrados
  const ruralDisplayByNorm: Record<string, string> = {};
  const otrosDisplayByNorm: Record<string, string> = {};

  // 2. Contabilizar los registros reales
  if (Array.isArray(registros)) {
    registros.forEach(r => {
      if (!r.comuna) return;
      const comunaOriginal = String(r.comuna).trim();
      const barrioNombreReal = r.barrio ? String(r.barrio).trim() : 'Sin barrio';
      const barrioNormalizado = normalizarNombreBarrio(barrioNombreReal);

      // Caso A: Zonas Rurales
      if (comunaOriginal.toLowerCase() === 'zonas rurales') {
        if (!resultado['Zonas Rurales']) {
          resultado['Zonas Rurales'] = {};
        }
        const keyNorm = barrioNormalizado || 'sinbarrio';
        if (!ruralDisplayByNorm[keyNorm]) {
          ruralDisplayByNorm[keyNorm] = barrioNombreReal;
        }
        const label = ruralDisplayByNorm[keyNorm];
        resultado['Zonas Rurales'][label] = (resultado['Zonas Rurales'][label] || 0) + 1;
        return;
      }

      // Encontrar la comuna oficial (insensible a mayúsculas/minúsculas)
      const comunaKey = Object.keys(barriosOficialesPorComuna).find(
        k => k.toLowerCase() === comunaOriginal.toLowerCase()
      );
      const comuna = comunaKey || comunaOriginal;

      // Intentar encontrar el barrio en la lista oficial de la comuna usando normalización
      const oficiales = comunaKey ? barriosOficialesPorComuna[comunaKey] : [];
      let encontrado = false;

      for (const nombreB of oficiales) {
        if (normalizarNombreBarrio(nombreB) === barrioNormalizado) {
          resultado[comuna][nombreB] += 1;
          encontrado = true;
          break;
        }
      }

      // Si no está en la lista oficial:
      if (!encontrado) {
        const tieneCoordenadas = Boolean(r.barrio_lat && r.barrio_lng);
        if (tieneCoordenadas) {
          if (!resultado[comuna]) {
            resultado[comuna] = {};
          }
          resultado[comuna][barrioNombreReal] = (resultado[comuna][barrioNombreReal] || 0) + 1;
        } else {
          // Barrio registrado sin coordenadas -> Apartado "Otros Barrios Registrados"
          if (!resultado[OTROS_BARRIOS_KEY]) {
            resultado[OTROS_BARRIOS_KEY] = {};
          }
          const keyNorm = `${barrioNormalizado || 'sinbarrio'}|${comuna.toLowerCase()}`;
          if (!otrosDisplayByNorm[keyNorm]) {
            otrosDisplayByNorm[keyNorm] = `${barrioNombreReal} (${comuna})`;
          }
          const label = otrosDisplayByNorm[keyNorm];
          resultado[OTROS_BARRIOS_KEY][label] = (resultado[OTROS_BARRIOS_KEY][label] || 0) + 1;
        }
      }
    });
  }
  
  return resultado;
}

interface MapaRegistrosProps {
  registros: any[];
  totalRegistros?: number;
}

// Dimensiones intrínsecas exactas del SVG oficial (/mapa-quibdo.svg)
const SVG_VIEWBOX_WIDTH = 202.68988;
const SVG_VIEWBOX_HEIGHT = 251.82337;
const SVG_ASPECT_RATIO = SVG_VIEWBOX_WIDTH / SVG_VIEWBOX_HEIGHT;

// Referencia histórica de calibración (1200x900) para mantener alineación exacta de los puntos
const REF_WIDTH = 1200;
const REF_HEIGHT = 900;
const SVG_DRAWN_WIDTH_IN_REF = REF_HEIGHT * SVG_ASPECT_RATIO;
const SVG_OFFSET_X_IN_REF = (REF_WIDTH - SVG_DRAWN_WIDTH_IN_REF) / 2;

const MapaRegistros: React.FC<MapaRegistrosProps> = ({ registros, totalRegistros = 0 }) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = React.useState<{ width: number; height: number } | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const availW = Math.max(0, el.clientWidth - padX);
      const availH = Math.max(0, el.clientHeight - padY);

      if (availW > 0 && availH > 0) {
        const width = Math.min(availW, availH * SVG_ASPECT_RATIO);
        const height = width / SVG_ASPECT_RATIO;
        setMapSize({ width, height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const barriosMarcados = useMemo(() => {
    if (!Array.isArray(registros)) return [];
    const registrosFiltrados = registros.filter(r => r.barrio_lat && r.barrio_lng);
    return registrosFiltrados.map(r => ({
      comuna: r.comuna,
      barrio: r.barrio,
      lat: typeof r.barrio_lat === 'string' ? parseFloat(r.barrio_lat) : r.barrio_lat,
      lng: typeof r.barrio_lng === 'string' ? parseFloat(r.barrio_lng) : r.barrio_lng,
    }));
  }, [registros]);

  // Conversión de lat/lng a porcentajes exactos sobre el SVG oficial de Quibdó
  const latLngToPercent = (lat: number, lng: number) => {
    const minLat = 5.6800;
    const maxLat = 5.7000;
    const minLng = -76.6820;
    const maxLng = -76.6400;

    const x = ((lng - minLng) / (maxLng - minLng)) * REF_WIDTH;
    const y = REF_HEIGHT - ((lat - minLat) / (maxLat - minLat)) * REF_HEIGHT;

    const leftPct = ((x - SVG_OFFSET_X_IN_REF) / SVG_DRAWN_WIDTH_IN_REF) * 100;
    const topPct = (y / REF_HEIGHT) * 100;

    return { leftPct, topPct };
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex items-center justify-center bg-white px-4 py-6 md:px-8 md:py-8 overflow-hidden"
    >
      {/* Contenedor del mapa ajustado al 100% dentro del marco blanco sin recortes */}
      <div
        className="relative select-none shrink-0"
        style={
          mapSize
            ? { width: `${mapSize.width}px`, height: `${mapSize.height}px` }
            : { height: '100%', aspectRatio: `${SVG_VIEWBOX_WIDTH} / ${SVG_VIEWBOX_HEIGHT}`, maxWidth: '100%' }
        }
      >
        <img
          src="/mapa-quibdo.svg"
          alt="Mapa oficial comunas Quibdó"
          className="w-full h-full object-contain select-none opacity-95 block"
        />

        {barriosMarcados.map((barrio, idx) => {
          const { leftPct, topPct } = latLngToPercent(barrio.lat, barrio.lng);
          const color = COMUNA_COLORS[barrio.comuna] || '#e74c3c';
          return (
            <div
              key={idx}
              className="absolute z-10 transition-transform hover:scale-150 cursor-pointer"
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
              title={`${barrio.barrio} (${barrio.comuna})`}
            >
              {/* Marker Ultra-fino: Borde blanco, centro color comuna */}
              <div
                className="w-2 h-2 md:w-2.5 md:h-2.5 rounded-full bg-white border-[0.5px] shadow-sm flex items-center justify-center"
                style={{ borderColor: 'rgba(255,255,255,0.85)' }}
              >
                <div
                  className="w-full h-full rounded-full border border-black/5"
                  style={{ backgroundColor: color }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating Pill - Ubicada en esquina superior izquierda sin tapar el título ni las comunas */}
      <div className="absolute top-5 left-5 sm:top-6 sm:left-8 flex items-center bg-[#333333]/90 backdrop-blur-md text-white px-4 sm:px-5 py-1.5 rounded-full shadow-2xl z-30 font-medium whitespace-nowrap border border-white/10">
        <span className="text-[11px] sm:text-[12px] opacity-70 uppercase tracking-widest font-black">Mostrando</span>
        <div className="mx-2.5 sm:mx-3 bg-white/20 px-2.5 py-0.5 rounded-lg font-black text-[11px] sm:text-[12px] tabular-nums">
          {registros.length}
        </div>
        <span className="text-[11px] sm:text-[12px] opacity-70 uppercase tracking-widest font-black">de</span>
        <div className="mx-2.5 sm:mx-3 font-black text-[11px] sm:text-[12px] tabular-nums text-white/60">
          {totalRegistros}
        </div>
        <span className="text-[10px] sm:text-[11px] opacity-50 uppercase tracking-widest font-black">Reg.</span>
      </div>
    </div>
  );
};

export default MapaRegistros;
