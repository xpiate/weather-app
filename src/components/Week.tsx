import { useEffect, useRef, useState, MouseEvent } from 'react';
import Stack from '@mui/material/Stack';
import ForecastDetailModal from './ForecastDetailModal';
import Day from './Day';
import ErrorModal from './ErrorModal';
import LoaderModal from './LoaderModal';
import Today from './Today';
import AlertBanner from './AlertBanner';
import { HalfDayWeather, FullDayWeather, HourlyByDate } from '../types/Weather';
import type { Place } from '../App';
import { fetchLatestObservation, Observation } from '../utils/observations';
import { WEATHER_API_ORIGIN, weatherApiUrl } from '../utils/weatherApi';
import { fetchHourlyForecast, localDate } from '../utils/hourly';
import { fetchPrecipGrid, periodAmounts, PrecipGrid } from '../utils/precipitation';
import { dayName, formatDate } from '../utils/dayTitle';
import { fetchActiveAlerts, WeatherAlert } from '../utils/alerts';

const SERVER_DOWN_MSG = 'We\'re sorry, the weather API\'s server is temporarily down. Please try again later';
const OUTSIDE_US_MSG = 'The National Weather Service only has forecasts for the US and its territories, and your location is outside that area. Pick a state instead.';

interface Props {
  place: Place,
  /** Called with the nearest town ("Hartford, CT") when the forecast is for your location. */
  onPlaceName?: (name: string) => void,
}

export default function Week(props: Props) {
  const { place, onPlaceName } = props;
  const [weather, setWeather] = useState({
    forecast: [] as FullDayWeather[],
    currentWeather: {} as HalfDayWeather,
    observation: null as Observation | null,
    error: false,
    errorMsg: SERVER_DOWN_MSG,
    errorTitle: 'Unexpected Error',
    loading: false,
  });
  const [hourly, setHourly] = useState<HourlyByDate>({});
  const [alerts, setAlerts] = useState<WeatherAlert[]>([]);
  // Kept after closing so the dialog doesn't go blank while it fades out
  const [detail, setDetail] = useState({
    day: null as FullDayWeather | null,
    show: false,
  });
  // Bumped per forecast load, so hourly data or precipitation amounts that arrive late
  // for a place we've since left are ignored
  const requestId = useRef(0);

  function halfDaysToFullDays(day: HalfDayWeather, night: HalfDayWeather, grid: PrecipGrid | null, today: string): FullDayWeather {
    const date = localDate(day.startTime);
    return {
      date,
      title: dayName(date, today, false),
      dateLabel: formatDate(date),
      dayDetailedForecast: day.detailedForecast,
      dayIcon: day.icon,
      dayName: day.name,
      dayPrecipAmounts: periodAmounts(day, grid),
      dayProbabilityOfPrecipitation: { unitCode: day.probabilityOfPrecipitation.unitCode, value: day.probabilityOfPrecipitation.value },
      dayShortForecast: day.shortForecast,
      dayTemperature: day.temperature,
      dayWindSpeed: day.windSpeed,
      nightDetailedForecast: night.detailedForecast,
      nightIcon: night.icon,
      nightName: night.name,
      nightPrecipAmounts: periodAmounts(night, grid),
      nightProbabilityOfPrecipitation: { unitCode: night.probabilityOfPrecipitation.unitCode, value: night.probabilityOfPrecipitation.value },
      nightShortForecast: night.shortForecast,
      nightTemperature: night.temperature,
      nightWindSpeed: night.windSpeed,
    }
  }

  /** A card with only the night half ("Tonight", when checking in the evening). */
  function nightOnlyDay(night: HalfDayWeather, grid: PrecipGrid | null, today: string): FullDayWeather {
    const date = localDate(night.startTime);
    return {
      date,
      title: dayName(date, today, true),
      dateLabel: formatDate(date),
      nightDetailedForecast: night.detailedForecast,
      nightIcon: night.icon,
      nightName: night.name,
      nightPrecipAmounts: periodAmounts(night, grid),
      nightProbabilityOfPrecipitation: { unitCode: night.probabilityOfPrecipitation.unitCode, value: night.probabilityOfPrecipitation.value },
      nightShortForecast: night.shortForecast,
      nightTemperature: night.temperature,
      nightWindSpeed: night.windSpeed,
    } as FullDayWeather;
  }

  function createFullDayArray(w: HalfDayWeather[], grid: PrecipGrid | null = null) {
    const combinedForecast = [] as FullDayWeather[];
    if (w.length === 0) return combinedForecast;

    // Dates are the location's own (read from the ISO string), not the viewer's
    const today = localDate(w[0].startTime);

    for (let i = 0; i < w.length; i++) {
      const period = w[i];
      const next = w[i + 1];
      const sameDateAsNext = next !== undefined && localDate(next.startTime) === localDate(period.startTime);

      if (period.isDaytime) {
        // Pair the day with that evening's night; a lone day at the end of the list is dropped
        if (sameDateAsNext && !next.isDaytime) {
          combinedForecast.push(halfDaysToFullDays(period, next, grid, today));
          i++;
        }
      } else if (i === 0) {
        // A night followed by a day on the same date is "Overnight" (midnight to 6am),
        // already covered by the Currently card, so it gets no card of its own.
        // Otherwise it's "Tonight" and gets a night-only card.
        const overnight = sameDateAsNext && next.isDaytime;
        if (!overnight) combinedForecast.push(nightOnlyDay(period, grid, today));
      }
    }

    return combinedForecast;
  }

  async function retrieveWeatherData() {
    const request = ++requestId.current;
    setHourly({});
    setAlerts([]);
    setWeather({
      ...weather,
      loading: true,
    });

    const weatherURL = `${WEATHER_API_ORIGIN}/points/${place.latitude},${place.longitude}`;
    let errorMsg = SERVER_DOWN_MSG;
    let errorTitle = 'Unexpected Error';

    // Alerts need only the point, so they load alongside everything else and never fail it
    fetchActiveAlerts(place.latitude, place.longitude).then(a => {
      if (request === requestId.current) setAlerts(a);
    });

    try {
      const res1 = await fetch(weatherURL);
      // 404 means the point is outside NWS coverage (only possible for "my location")
      if (res1.status === 404 && place.here) {
        errorMsg = OUTSIDE_US_MSG;
        errorTitle = 'Outside forecast area';
      }
      if (!res1.ok) throw new Error(`Points request failed: ${res1.status}`);
      const data = await res1.json();

      const town = data.properties.relativeLocation?.properties;
      if (place.here && town?.city) onPlaceName?.(town.state ? `${town.city}, ${town.state}` : town.city);

      // Live station reading runs alongside the forecast; it resolves to null on any failure
      const observationRequest = fetchLatestObservation(data.properties.observationStations);
      // So do precipitation amounts; they resolve to null on any failure
      const gridRequest = fetchPrecipGrid(data.properties.forecastGridData);

      // Hourly forecast arrives on its own and never holds up (or fails) the daily one
      fetchHourlyForecast(data.properties.forecastHourly).then(h => {
        if (request === requestId.current) setHourly(h);
      });

      const res2 = await fetch(weatherApiUrl(data.properties.forecast));
      if (!res2.ok) throw new Error(`Forecast request failed: ${res2.status}`);
      const finalData = await res2.json();

      const periods: HalfDayWeather[] = finalData.properties.periods;
      const observation = await observationRequest;

      setWeather({
        ...weather,
        currentWeather: periods[0],
        observation,
        forecast: createFullDayArray(periods),
        error: false,
        loading: false,
      });

      // Usually already here; if not, the cards show without amounts until it is
      const grid = await gridRequest;
      if (grid && request === requestId.current) {
        setWeather((w) => ({ ...w, forecast: createFullDayArray(periods, grid) }));
      }
    } catch (err) {
      console.error(err);
      // Don't leave the last place's forecast up under the new place's name
      setWeather({
        ...weather,
        forecast: [],
        currentWeather: {} as HalfDayWeather,
        observation: null,
        error: true,
        errorMsg,
        errorTitle,
        loading: false,
      });
    }
  }

  function handleErrorClose() {
    setWeather({
      ...weather,
      error: false,
    });
  }

  function handleDetailClick(e: MouseEvent<HTMLElement>, d: FullDayWeather) {
    setDetail({ day: d, show: true });
  }

  function handleDetailClose() {
    setDetail({
      ...detail,
      show: false,
    });
  }

  useEffect(() => {
    retrieveWeatherData()
    // Not on place.name: the header renaming "your location" to a town isn't a new place
  }, [place.latitude, place.longitude]);

  return (
    <>
      <Stack
        direction='column'
        spacing={{ xs: 2, sm: 4 }}
        sx={{ margin: { xs: '1em', sm: '2em' } }}
      >
        <AlertBanner alerts={alerts} />
        <Today period={weather.currentWeather} observation={weather.observation} />
        <Stack
          direction={{ xs: 'column', lg: 'row' }}
          useFlexGap
          spacing={{ xs: 1.25, sm: 2 }}
        >
          {weather.forecast.map((d: FullDayWeather, i: number) => (
            <Day key={i} d={d} i={i} handleDetailClick={handleDetailClick} />
          ))}
        </Stack>
      </Stack>

      <ForecastDetailModal
        day={detail.day}
        hours={detail.day ? hourly[detail.day.date] ?? [] : []}
        onClose={handleDetailClose}
        open={detail.show}
      />
      
      <LoaderModal
        msg="Loading Weather Data..."
        open={weather.loading}
      />
      
      <ErrorModal
        title={weather.errorTitle}
        open={weather.error}
        msg={weather.errorMsg}
        handleClose={handleErrorClose}
      />
    </>
  );
}
