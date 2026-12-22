// Fonds de carte MapTiler, un par thème.
const KEY = "7TQErbyvEqFlis3QMmSl";
const styleUrl = (id) =>
  `https://api.maptiler.com/maps/${id}/style.json?key=${KEY}`;

export const MAPTILER_STYLE_URL_LIGHT = styleUrl(
  "019f7c76-a3f8-751b-bedb-d7fe9d83d122",
);
export const MAPTILER_STYLE_URL_DARK = styleUrl(
  "019f7c73-0431-726f-ae5d-598a16a06771",
);
export const MAPTILER_STYLE_URL_DARK_BLUE = styleUrl(
  "01a00098-f343-7789-990e-687ae5296acd",
);
