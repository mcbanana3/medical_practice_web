import Button from "./Button.jsx";
import { PublishedReviews } from "./PracticeReviews.jsx";

export default function ReviewsTeaser() {
  return (
    <>
      <section className="reviews-teaser">
        <div className="container reviews-teaser-inner">
          <div>
            <p className="eyebrow">Reviews</p>
            <h2>Perspectives,<br />with context.</h2>
          </div>
          <div>
            <p>Read community feedback or share your own experience.</p>
            <Button to="/reviews" variant="light">Explore reviews</Button>
          </div>
          <span className="teaser-decoration" aria-hidden="true">“</span>
        </div>
      </section>
      <section className="section reviews-preview-section">
        <div className="container">
          <PublishedReviews limit={3} paginated={false} />
          <div className="reviews-section-actions">
            <Button to="/reviews">View all reviews</Button>
            <a className="button button--outline" href="/reviews#share-review">Write a review</a>
          </div>
        </div>
      </section>
    </>
  );
}
