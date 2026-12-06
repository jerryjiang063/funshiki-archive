import {createSearch} from './search.mjs';

let ready;
const shards = new Map();
function setup(root) {
  const get = async (path) => {
    const response = await fetch(root + path);
    if (!response.ok) throw new Error('搜索数据加载失败，请重试。');
    return response.json();
  };
  return Promise.all([get('catalog.json'), get('timeline.json'), get('shards.json')]).then(([catalog, timeline, keys]) => {
    const available = new Set(keys);
    return createSearch(catalog, timeline, (key) => {
      if (!available.has(key)) return {};
      if (!shards.has(key)) {
        shards.set(key, get('i/' + key + '.json').catch(error => { shards.delete(key); throw error; }));
        if (shards.size > 72) shards.delete(shards.keys().next().value);
      }
      return shards.get(key);
    });
  });
}
self.onmessage = async ({data: {root, options, sequence}}) => {
  try {
    ready ??= setup(root).catch(error => { ready = null; throw error; });
    self.postMessage({sequence, result: await (await ready)(options)});
  } catch (error) {
    self.postMessage({sequence, error: error.message});
  }
};
