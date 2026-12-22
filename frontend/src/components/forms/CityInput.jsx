import { useMemo } from 'react';
import { findCityEntry, getCitySuggestions } from '../../config/indianCities.js';
import PlaceAutocomplete from './PlaceAutocomplete.jsx';

export default function CityInput({
  name = 'city',
  label = 'City',
  value = '',
  placeholder = 'Start typing city...',
  onCitySelect,
  ...rest
}) {
  const suggestions = useMemo(() => getCitySuggestions(value, 8), [value]);

  return (
    <PlaceAutocomplete
      {...rest}
      name={name}
      label={label}
      value={value}
      placeholder={placeholder}
      suggestions={suggestions}
      emptyText="No matching city found. Pick a valid city."
      getItemKey={(entry) => `${entry.city}-${entry.state}`}
      getItemPrimary={(entry) => entry.city}
      getItemSecondary={(entry) => entry.state}
      onResolveExact={findCityEntry}
      onSelectItem={onCitySelect}
    />
  );
}
