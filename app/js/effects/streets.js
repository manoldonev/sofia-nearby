// Loads the sketch's street tiles as they come into view.
export function createStreetLoader(baseUrl, onLoaded) {
  const tiles = new Map();
  return {
    request(keys) {
      for (const key of keys) {
        if (tiles.has(key)) continue;
        tiles.set(key, null);
        // A missing tile has no streets; a network failure is retried on the next request.
        fetch(`${baseUrl}/${key}.json`)
          .then((response) => (response.ok ? response.json() : { streets: [], areas: [] }))
          .then((streets) => {
            tiles.set(key, streets);
            onLoaded();
          }, () => tiles.delete(key));
      }
    },
    loaded: (keys) => keys.map((key) => tiles.get(key)).filter(Boolean),
  };
}
