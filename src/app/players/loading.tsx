export default function Loading() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
      <div className="skeleton mb-6 h-10 w-72 rounded-lg" />
      <div className="flex gap-5">
        <div className="skeleton hidden h-[70vh] w-[288px] rounded-xl lg:block" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-10 rounded-lg" />
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="skeleton h-[52px] rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}
