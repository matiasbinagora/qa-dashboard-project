"use client";

export default function ErrorPage({reset}: {reset: () => void}) {
  return <main><h1>Tasks unavailable</h1><p>Check the database connection and try again.</p>
    <button className="primary" onClick={reset}>Try again</button></main>;
}
