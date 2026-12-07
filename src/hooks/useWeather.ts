import { useState, useEffect } from 'react';
import { WeatherData, HourlyForecast } from '../types';
import { authFetch } from '../lib/authSession';
import * as SunCalc from 'suncalc';

const getWindDirection = (degree: number): string => {
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return directions[Math.round(degree / 45) % 8];
};

const getMoonPhaseName = (phase: number, fraction: number): string => {
  if (fraction < 0.02 || phase < 0.03 || phase >= 0.97) return 'Luna Nuova';
  if (phase < 0.22) return 'Luna Crescente';
  if (phase < 0.28) return 'Primo Quarto';
  if (phase < 0.47) return 'Gibbosa Crescente';
  if (phase < 0.53) return 'Luna Piena';
  if (phase < 0.72) return 'Gibbosa Calante';
  if (phase < 0.78) return 'Ultimo Quarto';
  return 'Luna Calante';
};

const getTimeZoneOffsetMinutes = (dateNoonUtc: Date, timeZone: string): number => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(dateNoonUtc);
    const tzName = parts.find(p => p.type === 'timeZoneName')?.value || '';
    const match = tzName.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/i);
    if (match) {
      const sign = match[1] === '-' ? -1 : 1;
      const hours = parseInt(match[2], 10);
      const mins = parseInt(match[3] || '0', 10);
      return sign * (hours * 60 + mins);
    }
  } catch {}
  return 60;
};

const formatLocalHHmm = (d: Date | null | undefined, timeZone: string): string | undefined => {
  if (!d || isNaN(d.getTime())) return undefined;
  try {
    return new Intl.DateTimeFormat('it-IT', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
};

const extractIsoTimeHHmm = (isoStr: string | undefined): string | undefined => {
  if (!isoStr || !isoStr.includes('T')) return undefined;
  return isoStr.split('T')[1].substring(0, 5);
};

const computeAstroForDay = (
  dateStr: string,
  lat: number,
  lon: number,
  timeZone: string,
  apiSunrise?: string,
  apiSunset?: string
) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const noonUtc = (!isNaN(y) && !isNaN(m) && !isNaN(d))
    ? new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
    : new Date(dateStr);

  const tzOffsetMin = getTimeZoneOffsetMinutes(noonUtc, timeZone);

  const sunTimes = (SunCalc.getTimes as any)(noonUtc, lat, lon, 0, tzOffsetMin);
  const moonTimes = (SunCalc.getMoonTimes as any)(noonUtc, lat, lon, tzOffsetMin);
  const moonIllum = SunCalc.getMoonIllumination(noonUtc);
  const moonIllumination = Math.round((moonIllum?.fraction ?? 0) * 100);
  const moonPhase = getMoonPhaseName(moonIllum?.phase ?? 0, moonIllum?.fraction ?? 0);

  const sunrise = extractIsoTimeHHmm(apiSunrise) || formatLocalHHmm(sunTimes?.sunrise, timeZone);
  const sunset = extractIsoTimeHHmm(apiSunset) || formatLocalHHmm(sunTimes?.sunset, timeZone);
  const moonrise = formatLocalHHmm(moonTimes?.rise, timeZone);
  const moonset = formatLocalHHmm(moonTimes?.set, timeZone);
  const isMoonPresent = !moonTimes?.alwaysDown && moonIllumination >= 2 && Boolean(moonrise || moonset || moonTimes?.alwaysUp);

  return {
    moonPhase,
    moonIllumination,
    sunrise,
    sunset,
    moonrise,
    moonset,
    isMoonPresent
  };
};

export function useWeather(lat?: number, lon?: number) {
  const [weather, setWeather] = useState<WeatherData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Check if we have valid-looking coordinates
    if (lat === undefined || lon === undefined || isNaN(lat) || isNaN(lon)) return;

    const fetchWeather = async () => {
      setLoading(true);
      try {
        const response = await authFetch(
          `/api/weather?latitude=${encodeURIComponent(String(lat))}&longitude=${encodeURIComponent(String(lon))}`
        );
        
        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }
        
        const data = await response.json();
        const lakeTimezone = data.timezone || 'Europe/Rome';

        const dailyData: WeatherData[] = data.daily.time.map((dateStr: string, i: number) => {
          const startIdx = i * 24;
          const endIdx = startIdx + 24;
          
          const hourly: HourlyForecast[] = data.hourly.time.slice(startIdx, endIdx).map((timeStr: string, h: number) => {
            const idx = startIdx + h;
            const rawTime = timeStr.includes('T') ? timeStr.split('T')[1] : timeStr;
            const time = rawTime.substring(0, 5);
            return {
              time,
              temp: data.hourly.temperature_2m[idx],
              windSpeed: data.hourly.wind_speed_10m[idx],
              windDirection: getWindDirection(data.hourly.wind_direction_10m[idx]),
              rainProb: data.hourly.precipitation_probability[idx],
              rainAmount: data.hourly.precipitation[idx],
              condition: data.hourly.weather_code[idx] > 50 ? 'Pioggia' : 
                         data.hourly.weather_code[idx] > 0 ? 'Nuvoloso' : 'Sereno'
            };
          });

          const astro = computeAstroForDay(
            dateStr,
            lat,
            lon,
            lakeTimezone,
            data.daily.sunrise?.[i],
            data.daily.sunset?.[i]
          );

          return {
            date: dateStr,
            temp: data.daily.temperature_2m_max[i],
            tempMin: data.daily.temperature_2m_min[i],
            condition: data.daily.weather_code[i] > 50 ? 'Pioggia' : 
                       data.daily.weather_code[i] > 0 ? 'Nuvoloso' : 'Sereno',
            windSpeed: data.daily.wind_speed_10m_max[i],
            windDirection: getWindDirection(data.daily.wind_direction_10m_dominant[i]),
            rainProb: data.daily.precipitation_probability_max[i],
            rainAmount: data.daily.precipitation_sum[i],
            icon: data.daily.weather_code[i] > 50 ? 'cloud-rain' : 'sun',
            ...astro,
            hourly
          };
        });

        setWeather(dailyData);
      } catch (error) {
        console.error("Error fetching weather:", error);
        
        // Fallback to mock data to keep UI functional
        const mockData: WeatherData[] = Array.from({ length: 7 }).map((_, i) => {
          const d = new Date();
          d.setDate(d.getDate() + i);
          const dateStr = d.toISOString().split('T')[0];
          const astro = computeAstroForDay(dateStr, lat, lon, 'Europe/Rome');
          return {
            date: dateStr,
            temp: 15 + Math.random() * 5,
            tempMin: 8 + Math.random() * 4,
            condition: 'Offline',
            windSpeed: 10,
            windDirection: 'N',
            rainProb: 0,
            rainAmount: 0,
            icon: 'sun',
            ...astro,
            hourly: Array.from({ length: 24 }).map((_, h) => ({
              time: `${h.toString().padStart(2, '0')}:00`,
              temp: 12 + Math.random() * 6,
              windSpeed: 8,
              windDirection: 'N',
              rainProb: 0,
              rainAmount: 0,
              condition: 'N/A'
            }))
          };
        });
        setWeather(mockData);
      } finally {
        setLoading(false);
      }
    };

    fetchWeather();
  }, [lat, lon]);

  return { weather, loading };
}
