export type GeoPoint = {
  id: string;
  lat: number;
  lon: number;
};

export type GeoQuery = {
  center: { lat: number; lon: number };
  radiusMeters: number;
};

export type Bounds = {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
};

export type Region =
  | { type: "rectangle"; bounds: Bounds }
  | { type: "quadtree-node"; bounds: Bounds }
  | { type: "hexagon"; bounds: Bounds; center?: { lat: number; lon: number } };

export type SearchResult = {
  candidates: GeoPoint[];
  results: GeoPoint[];
  visitedRegions: Region[];
  stats: {
    totalPoints: number;
    candidateCount: number;
    resultCount: number;
    pointsChecked?: number; // Optional: number of points actually checked (for brute force)
  };
  details?: {
    searchTimeMs: number;
    distanceCalculations: number;
    algorithmSteps: string[];
    calculations: Array<{
      step: string;
      formula?: string;
      value?: string;
      explanation?: string;
    }>;
  };
};

export interface SpatialIndex {
  name(): string;
  insert(point: GeoPoint): void;
  search(query: GeoQuery): SearchResult;
}

