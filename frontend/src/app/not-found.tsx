import Link from "next/link";

export default function NotFound() {
  return (
    <div className="bg-surface flex-1 px-4 py-8 md:px-8">
      <h1 className="notice">This page could not be found.</h1>
      <Link href="/" className="btn btn-fill mt-6">
        Go to your documents
      </Link>
    </div>
  );
}
