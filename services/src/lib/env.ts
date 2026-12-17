export const env = {
  vehicles: process.env.VEHICLES_TABLE ?? 'kk-vehicles',
  hazards: process.env.HAZARDS_TABLE ?? 'kk-hazards',
  fog: process.env.FOG_TABLE ?? 'kk-fog',
  iotEndpoint: process.env.IOT_ENDPOINT ?? '',
  defaultVisibilityM: Number(process.env.DEFAULT_VISIBILITY_M ?? 40)
};
