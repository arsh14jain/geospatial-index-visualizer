import type { GeoPoint } from '../types';

/**
 * Generate random geospatial points.
 */
export function generateRandomPoints(count: number, bounds?: {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}): GeoPoint[] {
  const defaultBounds = {
    minLat: 12.8,
    maxLat: 13.1,
    minLon: 77.4,
    maxLon: 77.8,
  };

  const { minLat, maxLat, minLon, maxLon } = bounds || defaultBounds;

  const points: GeoPoint[] = [];
  for (let i = 0; i < count; i++) {
    points.push({
      id: `point-${i}`,
      lat: minLat + Math.random() * (maxLat - minLat),
      lon: minLon + Math.random() * (maxLon - minLon),
    });
  }

  return points;
}

