import { useMemo } from 'react';
import { findStateEntry, getStateSuggestions } from '../../config/indianCities.js';
import PlaceAutocomplete from './PlaceAutocomplete.jsx';

export default function StateInput({
  name = 'state',
  label = 'State',
  value = '',
  placeholder = 'Select state...',
  onStateSelect,
  ...rest
}) {
  const suggestions = useMemo(() => getStateSuggestions(value, 8), [value]);

  return (
    <PlaceAutocomplete
      {...rest}
      name={name}
      label={label}
      value={value}
      placeholder={placeholder}
      suggestions={suggestions}
      emptyText="No matching state found. Pick an Indian state or UT."
      getItemKey={(state) => state}
      getItemPrimary={(state) => state}
      onResolveExact={findStateEntry}
      onSelectItem={onStateSelect}
    />
  );
}
