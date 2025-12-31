# Geospatial Index Visualizer

Interactive web application for visualizing and comparing different geospatial indexing algorithms.

## Overview

This project demonstrates how various spatial indexing algorithms work by visualizing their search strategies, query execution, and performance characteristics. Each algorithm is implemented with a pluggable interface and includes detailed explanations of how it operates.

## Features

- Visual comparison of multiple indexing algorithms
- Real-time query execution with live statistics
- Step-by-step algorithm explanations
- Executed query code visualization
- Performance metrics and interesting facts
- Dark mode interface

## Algorithms

- **Brute Force**: Baseline algorithm that checks every point sequentially
- **Geohash**: Fixed-precision grid-based indexing using base32 encoding
- **Quadtree**: Adaptive spatial subdivision into quadrants
- **S2**: Google's hierarchical sphere decomposition with optimal cell covering
- **H3**: Uber's hexagonal hierarchical geospatial indexing system

## Getting Started

### Prerequisites

- Node.js 18+ and npm

### Installation

```bash
npm install
```

### Development

```bash
npm run dev
```

Starts a development server at http://localhost:3000

### Build

```bash
npm run build
```

## Usage

1. Select an indexing algorithm from the dropdown
2. Adjust the search radius using the slider
3. Click on the map to set the query center
4. Observe the visualization showing:
   - Visited regions (blue rectangles, hexagons for H3)
   - Candidate points (yellow)
   - Final results (green)
   - Performance statistics

## Architecture

### Pluggable Index Interface

All spatial indexes implement the `SpatialIndex` interface:

```typescript
interface SpatialIndex {
  name(): string;
  insert(point: GeoPoint): void;
  search(query: GeoQuery): SearchResult;
}
```

### Two-Phase Search

1. **Broad Phase**: Index returns candidate points and visited regions
2. **Narrow Phase**: Exact Haversine distance filtering applied to candidates

## Project Structure

```
src/
├── types.ts              # Core type definitions
├── indexes/
│   ├── BruteForce.ts    # Baseline implementation
│   ├── Geohash.ts       # Geohash-based index
│   ├── Quadtree.ts      # Quadtree-based index
│   ├── S2.ts            # S2-based index
│   └── H3.ts            # H3-based index
├── utils/
│   └── haversine.ts     # Distance calculation
├── data/
│   └── generator.ts     # Random point generation
├── visualization/
│   └── map.ts           # Leaflet map visualization
└── main.ts              # Application entry point
```

## Technologies

- TypeScript
- Vite
- Leaflet.js
- OpenStreetMap tiles

## License

MIT
