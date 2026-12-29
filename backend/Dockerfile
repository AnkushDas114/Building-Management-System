FROM php:8.3-apache
RUN docker-php-ext-install pdo_mysql && a2enmod rewrite headers
ENV APACHE_DOCUMENT_ROOT=/var/www/app/public
RUN sed -ri 's!/var/www/html!/var/www/app/public!g' /etc/apache2/sites-available/*.conf \
 && sed -ri 's!AllowOverride None!AllowOverride All!g' /etc/apache2/apache2.conf \
 && printf '<Directory /var/www/app/public>\n AllowOverride All\n Require all granted\n</Directory>\nServerName localhost\n' > /etc/apache2/conf-enabled/app.conf \
 && printf 'expose_php=Off\ndisplay_errors=Off\nlog_errors=On\nupload_max_filesize=10M\npost_max_size=12M\n' > /usr/local/etc/php/conf.d/app.ini
COPY . /var/www/app
COPY docker/entrypoint.sh /usr/local/bin/app-entrypoint
RUN chmod +x /usr/local/bin/app-entrypoint && mkdir -p /var/app/uploads && chown www-data:www-data /var/app/uploads
ENTRYPOINT ["app-entrypoint"]
WORKDIR /var/www/app
CMD ["apache2-foreground"]
