import { useState, useEffect } from "react";
import HomeCityField from "../components/HomeCityField";
import { apiService } from "../api/apiService";

export default function ResidentDetails({ details, disabled }) {
  const [city, setCity] = useState(details.city || "");
  const [cities, setCities] = useState([]);
  useEffect(() => {
    apiService
      .citySuggestions()
      .then(setCities)
      .catch(() => setCities([]));
  }, []);
  return (
    <>
      <label>
        Full name
        <input
          name="fullName"
          required
          autoComplete="name"
          maxLength={160}
          defaultValue={details.fullName}
          placeholder="Your full name"
        />
      </label>
      <HomeCityField
        cities={cities}
        city={city}
        onChoose={setCity}
        disabled={disabled}
      />
    </>
  );
}
