# Skybox Textures

This directory contains cube map textures for the skybox background layer.

## Current Texture Sets

### Tycho-2 Star Catalog (Included)

Authentic NASA star catalog with 2.4 million stars plotted with accurate positions, colors, and magnitudes.

**Source:** [NASA SVS Tycho Catalog Skymap](https://svs.gsfc.nasa.gov/3572)

- Downloaded equirectangular projection (4096x2048)
- Converted to cube map using [Panorama to Cubemap](https://jaxry.github.io/panorama-to-cubemap/)
- Cube rotation: 180°

**Available resolutions:**

- `tycho2-1k/` - 1024×1024 per face (about 2.4 MB total, default)
- `tycho2-2k/` - 2048×2048 per face (about 6 MB total)
- `tycho2-4k/` - 4096×4096 per face (about 21 MB total)

## Adding New Texture Sets

### Recommended Sources

#### ESO Milky Way (High Quality - Free for Non-Commercial)

1. Visit: https://www.eso.org/public/images/eso0932a/
2. Download highest resolution (8K+)
3. Convert using https://jaxry.github.io/panorama-to-cubemap/
4. Set cube rotation to 180°
5. Export 6 faces as JPEG

#### Poly Haven (CC0 - Public Domain)

1. Visit: https://polyhaven.com/hdris/skies
2. Search for "night sky" or "space"
3. Download 4K or 8K HDRI
4. Convert using tool above

### File Structure

Each texture set needs 6 cube map faces in its own directory:

```
assets/
  tycho2-1k/
    px.jpg  (positive X / right)
    nx.jpg  (negative X / left)
    py.jpg  (positive Y / top)
    ny.jpg  (negative Y / bottom)
    pz.jpg  (positive Z / front)
    nz.jpg  (negative Z / back)
  your-new-set/
    px.jpg
    nx.jpg
    ...
```

### Requirements

- **Format:** JPEG (recommended) or PNG
- **Resolution:** All 6 faces must be square and same size
- **Power of 2:** 512, 1024, 2048, or 4096 pixels
- **Naming:** Exactly: `px.jpg`, `nx.jpg`, `py.jpg`, `ny.jpg`, `pz.jpg`, `nz.jpg`

### Using New Texture Sets

The app loads these textures from a CDN address pinned to one commit, so adding files here changes nothing
until that address moves.

1. Commit the new files and push them.
2. In a second commit, set the SHA in `SKYBOX_CDN_BASE` (`../index.ts`) to the first one. Check the URL
   answers before you do; the command is in the comment above it.
3. Add the set's name to the type in `../index.ts`:

```typescript
textureSet?: 'tycho2-1k' | 'tycho2-2k' | 'tycho2-4k' | 'your-new-set' | 'custom';
```

4. Add its branch in the `cesium` renderer there, beside the other sets, and its name to the
   `textureSet` option in `packages/module-system/globe/module/src/catalog.ts`.
