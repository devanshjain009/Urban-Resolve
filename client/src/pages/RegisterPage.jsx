import { useState, useEffect } from "react";
import HomeCityField from "../components/HomeCityField";
import { apiService } from "../api/apiService";
import { useUser } from "../context/shared";

export default function ResidentDetails({ details, disabled }) {
  const { loading } = useUser();
  const [city, setCity] = useState(details.city || "");
  const [cities, setCities] = useState([]);
  useEffect(() => {
    if (loading) return;
    apiService
      .citySuggestions()
      .then(setCities)
      .catch(() => setCities([]));
  }, [loading]);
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
