-- Waste calendars: place/street/house number of the Alb-Donau-Kreis portal become a generic path
UPDATE `calendar` SET `config` = json_object(
  'provider', json_extract(`config`, '$.provider'),
  'path', json_array(
    json_object('id', CAST(json_extract(`config`, '$.placeId') AS TEXT), 'name', ''),
    json_object('id', CAST(json_extract(`config`, '$.streetId') AS TEXT) || '|' || coalesce(json_extract(`config`, '$.district'), ''), 'name', ''),
    json_object('id', json_extract(`config`, '$.houseNumber'), 'name', json_extract(`config`, '$.houseNumber'))
  ),
  'address', json_extract(`config`, '$.address')
)
WHERE `kind` = 'waste' AND json_extract(`config`, '$.placeId') IS NOT NULL;
